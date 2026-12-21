import { after, type NextRequest } from "next/server";
import { contentHash, extractContacts, formatContacts } from "@jobsafe/shared";
import {
  ApiError,
  corsPreflight,
  handleApiError,
  json,
  parseBody,
  parseQuery,
  requireUser,
} from "@/lib/api";
import { jobCreateSchema, jobsListQuerySchema } from "@/lib/validation";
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
 * GET  /api/jobs  — list the signed-in user's jobs (filters, search, pagination).
 * POST /api/jobs  — create a job (extension capture or paste), run the instant
 *                   rules check (plan section 3: save -> run rules), and record
 *                   the result. The extension authenticates with a Bearer token.
 * DELETE /api/jobs — delete ALL of the user's jobs (settings page).
 */

export function OPTIONS() {
  return corsPreflight();
}

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  try {
    const params = parseQuery(request, jobsListQuerySchema);
    const { supabase } = await requireUser();

    const embed = params.status ? "*, applications!inner(status)" : "*, applications(status)";
    const from = (params.page - 1) * params.limit;
    let query = supabase
      .from("jobs")
      .select(embed, { count: "exact" })
      .order("captured_at", { ascending: false })
      .range(from, from + params.limit - 1);

    const qSafe = params.q?.replace(/[,()"]+/g, " ").trim();
    if (qSafe) {
      query = query.or(
        `title.ilike.%${qSafe}%,company_name.ilike.%${qSafe}%,description.ilike.%${qSafe}%`,
      );
    }
    if (params.platform) query = query.eq("source_platform", params.platform);
    if (params.status) query = query.eq("applications.status", params.status);
    if (params.risk) query = query.eq("latest_risk_level", params.risk);

    const { data, count, error } = await query;
    if (error) throw new ApiError(500, "Could not load jobs");

    return json({ jobs: data ?? [], total: count ?? 0, page: params.page, limit: params.limit });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await parseBody(request, jobCreateSchema);
    const { supabase, user } = await requireUser(request);

    const limit = rateLimit(rateLimitKey(["jobs-post", user.id]), 30, 60_000);
    if (!limit.ok) {
      return json({ error: "Too many saves. Slow down a bit and try again." }, 429);
    }

    // Stable de-dup key for later check caching (plan section 4.1 / 7.6).
    const hash = await contentHash({
      title: body.title,
      company: body.company_name,
      description: body.description,
    });

    // Duplicate detection per user (PRD v0.2 5.1): same normalized content.
    // Return the existing job instead of creating a second copy.
    const { data: existing } = await supabase
      .from("jobs")
      .select("id")
      .eq("user_id", user.id)
      .eq("content_hash", hash)
      .limit(1)
      .maybeSingle();
    if (existing) {
      const existingId = (existing as { id: string }).id;
      const [{ data: existingJob }, { data: latestChecks }] = await Promise.all([
        supabase.from("jobs").select("*").eq("id", existingId).maybeSingle(),
        supabase
          .from("scam_checks")
          .select(
            "id, risk_level, confidence, rules_fired, status, used_ai, result, error, created_at",
          )
          .eq("job_id", existingId)
          .order("created_at", { ascending: false })
          .limit(1),
      ]);
      return json(
        {
          job: existingJob,
          check: latestChecks?.[0] ?? null,
          status: "duplicate",
          reason: "duplicate",
        },
        200,
      );
    }

    const { data: job, error } = await supabase
      .from("jobs")
      .insert({
        user_id: user.id,
        source_platform: body.source_platform,
        source_url: body.source_url ?? null,
        title: body.title ?? null,
        company_name: body.company_name ?? null,
        location: body.location ?? null,
        work_type: body.work_type ?? null,
        salary_text: body.salary_text ?? null,
        description: body.description,
        contact_text:
          body.contact_text ?? formatContacts(extractContacts(body.description)) ?? null,
        adapter_version: body.adapter_version ?? null,
        posted_at: body.posted_at ?? null,
        expires_at: body.expires_at ?? null,
        posted_at_approximate: body.posted_at_approximate ?? false,
        content_hash: hash,
      })
      .select()
      .single();
    if (error || !job) {
      console.error("[api/jobs] insert failed:", error?.code ?? "unknown");
      throw new ApiError(500, "Could not save the job. Please try again.");
    }

    // Seed the application pipeline row (status: saved).
    const { error: appError } = await supabase.from("applications").insert({
      job_id: (job as { id: string }).id,
      user_id: user.id,
      status: "saved",
    });
    if (appError) {
      // Non-fatal: the job is saved; the detail page treats a missing row as "saved".
      console.error("[api/jobs] application seed failed:", appError.code);
    }

    // Phase 2: instant rules-only scam check. AI/tool checks land in Phase 4;
    // the check row already exists so the UI and status flow are stable.
    const ruleHits = runRules({
      title: body.title,
      company: body.company_name,
      description: body.description,
      contact: body.contact_text,
      salaryText: body.salary_text,
      sourceUrl: body.source_url,
    });
    const level = combineRisk(ruleHits);

    // Queue the AI/tool check in the background (plan 7.6). When AI is not
    // configured, capped for today, or served from cache this returns the
    // applicable check row; otherwise it inserts a pending one.
    const queued = await queueAiCheck({
      supabase,
      userId: user.id,
      job: job as CheckJob,
      ruleHits,
      level,
    });

    let check: unknown = queued.check;
    if (!check) {
      // Rules-only result (Phase 2 behavior, still the default without AI keys).
      check = await insertRulesOnlyCheck(
        supabase,
        user.id,
        (job as { id: string }).id,
        ruleHits,
        level,
      );
    }

    if (queued.queuedCheckId) {
      const checkId = queued.queuedCheckId;
      after(() => processCheck(checkId));
    }

    return json(
      {
        job,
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

export async function DELETE() {
  try {
    const { supabase, user } = await requireUser();
    const { count, error } = await supabase
      .from("jobs")
      .delete({ count: "exact" })
      .eq("user_id", user.id);
    if (error) throw new ApiError(500, "Could not delete jobs. Please try again.");
    return json({ deleted: count ?? 0 });
  } catch (error) {
    return handleApiError(error);
  }
}
