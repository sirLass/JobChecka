import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, corsPreflight, handleApiError, json, requireUser } from "@/lib/api";
import { rateLimit, rateLimitKey } from "@/lib/rate-limit";
import { runRules } from "@/lib/scam/rules";
import { combineRisk } from "@/lib/scam/score";
import {
  insertRulesOnlyCheck,
  processCheck,
  queueAiCheck,
  type CheckJob,
} from "@/lib/scam/process-check";
/**
 * POST /api/jobs/:id/check — (re-)run the check: rules now, AI in the background.
 * GET  /api/jobs/:id/check — latest check status/result, used for polling.
 *
 * The extension authenticates with a Bearer token; the dashboard uses cookies.
 * The AI call runs in `after()` so the response returns immediately (plan 7.6).
 */

export const maxDuration = 60;

const uuid = z.uuid();

export function OPTIONS() {
  return corsPreflight();
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!uuid.safeParse(id).success) throw new ApiError(404, "Job not found");

    const { supabase } = await requireUser(request);
    const { data: job } = await supabase.from("jobs").select("id").eq("id", id).maybeSingle();
    if (!job) throw new ApiError(404, "Job not found");

    const { data: checks } = await supabase
      .from("scam_checks")
      .select(
        "id, risk_level, confidence, rules_fired, status, used_ai, result, error, created_at, finished_at",
      )
      .eq("job_id", id)
      .order("created_at", { ascending: false })
      .limit(1);

    return json({ check: checks?.[0] ?? null });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!uuid.safeParse(id).success) throw new ApiError(404, "Job not found");

    const { supabase, user } = await requireUser(request);
    const limit = rateLimit(rateLimitKey(["check-post", user.id]), 10, 60_000);
    if (!limit.ok) {
      return json({ error: "Too many checks. Try again in a minute." }, 429);
    }

    // RLS scopes this to the owner; null means "not yours / gone".
    const { data: job, error } = await supabase
      .from("jobs")
      .select(
        "id, user_id, title, company_name, description, contact_text, salary_text, source_url, content_hash",
      )
      .eq("id", id)
      .maybeSingle();
    if (error) throw new ApiError(500, "Could not load the job");
    if (!job) throw new ApiError(404, "Job not found");

    const row = job as CheckJob;
    const ruleHits = runRules({
      title: row.title ?? undefined,
      company: row.company_name ?? undefined,
      description: row.description,
      contact: row.contact_text ?? undefined,
      salaryText: row.salary_text ?? undefined,
      sourceUrl: row.source_url ?? undefined,
    });
    const level = combineRisk(ruleHits);

    const queued = await queueAiCheck({
      supabase,
      userId: user.id,
      job: row,
      ruleHits,
      level,
    });

    if (queued.queuedCheckId) {
      const checkId = queued.queuedCheckId;
      after(() => processCheck(checkId));
    }

    const check =
      queued.check ?? (await insertRulesOnlyCheck(supabase, user.id, row.id, ruleHits, level));

    return json(
      {
        check,
        status: queued.queuedCheckId ? "pending" : "done",
        reason: queued.reason ?? null,
      },
      201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}
