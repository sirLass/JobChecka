/**
 * Background check pipeline (PRD 5.2.1, plan 7.6).
 *
 * `queueAiCheck` runs in the request: cache lookup by content hash, per-user
 * daily cap, then insert a pending scam_checks row. `processCheck` runs after
 * the response (Next `after()`): claim the row, run tools + Groq, validate, and
 * write the result back with retries. Both halves are idempotent.
 */

import {
  CHECK_MAX_RETRIES,
  DEFAULT_AI_DAILY_LIMIT_PER_USER,
  type Post,
  type ReportKey,
  type RiskLevel,
  type WarningListEntry,
} from "@jobsafe/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { createGroqClient, explainPost, type ChatClient } from "./groq.ts";
import { combineRisk, confidenceFor } from "./score.ts";
import { runRules, type RuleHit } from "./rules.ts";
import { createToolImpls, type ToolContext, type ToolImpls } from "./tools.ts";
import {
  bannedClaimsIn,
  buildPostText,
  finalizeModelOutput,
  parseModelOutput,
  rulesOnlyResult,
} from "./validate.ts";

export interface CheckJob {
  id: string;
  user_id: string;
  title: string | null;
  company_name: string | null;
  description: string;
  contact_text: string | null;
  salary_text: string | null;
  source_url: string | null;
  content_hash: string;
}

export interface AiOutcome {
  result: ReturnType<typeof rulesOnlyResult>;
  usedAi: boolean;
  toolResults: Record<string, unknown[]>;
  droppedFlags?: number;
  usage: { promptTokens: number; completionTokens: number };
  durationMs: number;
}

export interface RunAiDeps {
  client: ChatClient | null;
  toolImpls: ToolImpls;
}

function toPost(job: CheckJob): Post {
  return {
    title: job.title ?? undefined,
    company: job.company_name ?? undefined,
    description: job.description,
    contact: job.contact_text ?? undefined,
    salaryText: job.salary_text ?? undefined,
    sourceUrl: job.source_url ?? undefined,
  };
}

/**
 * Rules first, then at most two AI attempts (parse/schema/banned-claims
 * feedback loop). Any failure falls back to the rules-only result.
 */
export async function runAiCheck(
  job: CheckJob,
  ruleHits: RuleHit[],
  deps: RunAiDeps,
): Promise<AiOutcome> {
  const rulesLevel = combineRisk(ruleHits);
  const fallback = rulesOnlyResult(ruleHits, rulesLevel);
  if (!deps.client) {
    return {
      result: fallback,
      usedAi: false,
      toolResults: {},
      usage: { promptTokens: 0, completionTokens: 0 },
      durationMs: 0,
    };
  }

  const post = toPost(job);
  const postText = buildPostText(post);
  const toolResults: Record<string, unknown[]> = {};
  const usage = { promptTokens: 0, completionTokens: 0 };
  let durationMs = 0;
  let correction: string | undefined;

  for (let attempt = 0; attempt < 2; attempt++) {
    const outcome = await explainPost({
      post,
      ruleHits,
      client: deps.client,
      toolImpls: deps.toolImpls,
      correction,
    });
    usage.promptTokens += outcome.usage.promptTokens;
    usage.completionTokens += outcome.usage.completionTokens;
    durationMs += outcome.durationMs;
    for (const [name, results] of Object.entries(outcome.toolResults)) {
      (toolResults[name] ??= []).push(...results);
    }
    if (!outcome.content) break;

    const parsed = parseModelOutput(outcome.content);
    if (!parsed.ok || !parsed.output) {
      correction = parsed.errors.slice(0, 5).join("; ");
      continue;
    }
    const banned = bannedClaimsIn(parsed.output);
    if (banned.length > 0) {
      correction = `remove or rephrase these disallowed words: ${banned.join(", ")}`;
      continue;
    }

    const finalized = finalizeModelOutput(parsed.output, {
      postText,
      toolText: JSON.stringify(toolResults),
      rulesLevel,
    });
    return {
      result: finalized.result,
      usedAi: true,
      toolResults,
      droppedFlags: finalized.droppedFlags,
      usage,
      durationMs,
    };
  }

  return { result: fallback, usedAi: false, toolResults, usage, durationMs };
}

// ---------------------------------------------------------------------------
// Database side
// ---------------------------------------------------------------------------

interface ScamCheckRow {
  id: string;
  job_id: string;
  risk_level: string;
  confidence: string;
  result: unknown;
  tool_results: Record<string, unknown>;
  model: string | null;
}

export interface QueueOutcome {
  /** Newly inserted check (pending AI or cached), or null when nothing queued. */
  check: ScamCheckRow | null;
  /** Set when a pending AI check was inserted and must be processed. */
  queuedCheckId: string | null;
  reason?: "not_configured" | "daily_limit" | "disabled_by_user" | "consent_required";
}

const CACHE_MAX_AGE_DAYS = 14;

function startOfUtcDay(): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  ).toISOString();
}

async function findCachedCheck(
  supabase: SupabaseClient,
  userId: string,
  job: CheckJob,
): Promise<ScamCheckRow | null> {
  const since = new Date(Date.now() - CACHE_MAX_AGE_DAYS * 86_400_000).toISOString();
  const { data: sameHashJobs } = await supabase
    .from("jobs")
    .select("id")
    .eq("user_id", userId)
    .eq("content_hash", job.content_hash)
    .limit(20);
  const ids = (sameHashJobs ?? []).map((row) => (row as { id: string }).id);
  if (ids.length === 0) return null;

  const { data } = await supabase
    .from("scam_checks")
    .select("id, job_id, risk_level, confidence, result, tool_results, model")
    .in("job_id", ids)
    .eq("status", "done")
    .eq("used_ai", true)
    .eq("cached", false)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1);
  return (data?.[0] as ScamCheckRow | undefined) ?? null;
}

/**
 * Decide whether an AI check can run for this job: reuse a cached result for
 * identical content, enforce the daily cap, otherwise insert a pending row.
 * Returns null check when the caller should record a rules-only result.
 */
export async function queueAiCheck(deps: {
  supabase: SupabaseClient;
  userId: string;
  job: CheckJob;
  ruleHits: RuleHit[];
  level: RiskLevel;
}): Promise<QueueOutcome> {
  const { supabase, userId, job, ruleHits, level } = deps;

  if (!createGroqClient()) {
    return { check: null, queuedCheckId: null, reason: "not_configured" };
  }

  // Explicit consent before the first AI call (PRD 8.1). Undecided users keep
  // the rules result; declining turns AI off entirely.
  const { data: consent } = await supabase.rpc("my_ai_consent");
  if (consent !== "granted") {
    return {
      check: null,
      queuedCheckId: null,
      reason: consent === "declined" ? "disabled_by_user" : "consent_required",
    };
  }

  // Per-user AI toggle (Settings). A missing profile defaults to enabled.
  const { data: aiEnabled } = await supabase.rpc("my_ai_checks_enabled");
  if (aiEnabled === false) {
    return { check: null, queuedCheckId: null, reason: "disabled_by_user" };
  }

  const cached = await findCachedCheck(supabase, userId, job);
  const now = new Date().toISOString();
  if (cached) {
    const { data } = await supabase
      .from("scam_checks")
      .insert({
        job_id: job.id,
        user_id: userId,
        risk_level: cached.risk_level,
        confidence: cached.confidence,
        rules_fired: ruleHits,
        tool_results: cached.tool_results,
        result: cached.result,
        status: "done",
        used_ai: true,
        cached: true,
        model: cached.model,
        started_at: now,
        finished_at: now,
      })
      .select()
      .single();
    return { check: (data as ScamCheckRow | null) ?? null, queuedCheckId: null };
  }

  const limit = Number(process.env.AI_DAILY_LIMIT_PER_USER ?? DEFAULT_AI_DAILY_LIMIT_PER_USER);
  const { count } = await supabase
    .from("scam_checks")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("used_ai", true)
    .eq("cached", false)
    .gte("created_at", startOfUtcDay());
  if ((count ?? 0) >= limit) {
    return { check: null, queuedCheckId: null, reason: "daily_limit" };
  }

  const { data } = await supabase
    .from("scam_checks")
    .insert({
      job_id: job.id,
      user_id: userId,
      risk_level: level,
      confidence: confidenceFor(level),
      rules_fired: ruleHits,
      status: "pending",
    })
    .select()
    .single();
  if (!data) return { check: null, queuedCheckId: null };
  return { check: data as ScamCheckRow, queuedCheckId: (data as ScamCheckRow).id };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function orQuoted(value: string): string {
  return `"${value.replace(/"/g, "")}"`;
}

async function warningListLookup(
  admin: SupabaseClient,
  entryKey: string,
): Promise<WarningListEntry[]> {
  const { data } = await admin
    .from("warning_lists")
    .select("list_name, source_url, entry_key, entry_raw")
    .ilike("entry_key", `%${escapeLike(entryKey)}%`)
    .limit(5);
  return (data ?? []) as WarningListEntry[];
}

async function userReportCounts(
  admin: SupabaseClient,
  keys: ReportKey,
): Promise<{ count: number; latest?: string }> {
  const filters: string[] = [];
  if (keys.company_key) filters.push(`company_key.eq.${orQuoted(keys.company_key)}`);
  if (keys.domain_key) filters.push(`domain_key.eq.${orQuoted(keys.domain_key)}`);
  if (keys.contact_key) filters.push(`contact_key.eq.${orQuoted(keys.contact_key)}`);
  if (filters.length === 0) return { count: 0 };

  const { data, count } = await admin
    .from("reports")
    .select("created_at", { count: "exact" })
    .or(filters.join(","))
    .order("created_at", { ascending: false })
    .limit(1);
  const latest = (data?.[0] as { created_at?: string } | undefined)?.created_at;
  return { count: count ?? 0, latest };
}

/**
 * Record a rules-only check row (the instant result). Used when AI is not
 * configured, the daily cap is hit, or a re-check is requested with no AI slot.
 */
export async function insertRulesOnlyCheck(
  supabase: SupabaseClient,
  userId: string,
  jobId: string,
  ruleHits: RuleHit[],
  level: RiskLevel,
): Promise<ScamCheckRow | null> {
  const at = new Date().toISOString();
  const { data, error } = await supabase
    .from("scam_checks")
    .insert({
      job_id: jobId,
      user_id: userId,
      risk_level: level,
      confidence: confidenceFor(level),
      rules_fired: ruleHits,
      status: "done",
      used_ai: false,
      started_at: at,
      finished_at: at,
    })
    .select()
    .single();
  if (error) {
    console.error("[scam] rules check insert failed:", error.code);
    return null;
  }
  return data as ScamCheckRow;
}

/**
 * Tool context for server-side callers: network tools always work; warning
 * lists and community report counts need the service-role client.
 */
export function createToolContext(admin: SupabaseClient | null): ToolContext {
  if (!admin) return { fetch };
  return {
    fetch,
    warningListLookup: (key) => warningListLookup(admin, key),
    userReportCounts: (keys) => userReportCounts(admin, keys),
  };
}

/**
 * Worker: process one pending check. Claims the row atomically, retries up to
 * CHECK_MAX_RETRIES, and always leaves the row in a terminal or re-claimable
 * state. Never logs or stores post content.
 */
export async function processCheck(checkId: string): Promise<void> {
  const admin = createAdminClient();
  if (!admin) return;

  for (let attempt = 0; attempt <= CHECK_MAX_RETRIES; attempt++) {
    const { data: claimed } = await admin
      .from("scam_checks")
      .update({
        status: "running",
        attempts: attempt + 1,
        started_at: new Date().toISOString(),
        error: null,
      })
      .eq("id", checkId)
      .eq("status", "pending")
      .select("id, job_id")
      .maybeSingle();
    if (!claimed) return; // already processed or claimed elsewhere

    const jobId = (claimed as { job_id: string }).job_id;
    try {
      const { data: job } = await admin
        .from("jobs")
        .select(
          "id, user_id, title, company_name, description, contact_text, salary_text, source_url, content_hash",
        )
        .eq("id", jobId)
        .maybeSingle();
      if (!job) throw new Error("job_missing");

      const row = job as CheckJob;
      const ruleHits = runRules(toPost(row));
      const client = createGroqClient();
      const toolContext = createToolContext(admin);
      const outcome = await runAiCheck(row, ruleHits, {
        client,
        toolImpls: createToolImpls(toolContext),
      });

      await admin
        .from("scam_checks")
        .update({
          status: "done",
          result: outcome.result,
          risk_level: outcome.result.risk_level,
          confidence: outcome.result.confidence,
          rules_fired: ruleHits,
          tool_results: outcome.toolResults,
          used_ai: outcome.usedAi,
          model: outcome.usedAi ? (client?.model ?? null) : null,
          prompt_tokens: outcome.usage.promptTokens,
          completion_tokens: outcome.usage.completionTokens,
          duration_ms: outcome.durationMs,
          finished_at: new Date().toISOString(),
          error: null,
        })
        .eq("id", checkId);
      return;
    } catch {
      const last = attempt === CHECK_MAX_RETRIES;
      if (last) {
        await admin
          .from("scam_checks")
          .update({
            status: "failed",
            error: "check_failed",
            finished_at: new Date().toISOString(),
          })
          .eq("id", checkId);
        return;
      }
      await admin
        .from("scam_checks")
        .update({ status: "pending", error: "retrying" })
        .eq("id", checkId);
    }
  }
}
