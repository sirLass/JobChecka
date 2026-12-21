import type { NextRequest } from "next/server";
import { contentHash } from "@jobsafe/shared";
import { ApiError, handleApiError, json, parseBody, requireUser } from "@/lib/api";
import { rateLimit, rateLimitKey } from "@/lib/rate-limit";
import { extractApplicationFields } from "@/lib/scam/extract-application";
import { createGroqClient } from "@/lib/scam/groq";
import { pastApplicationSchema } from "@/lib/validation";

/**
 * POST /api/applications/past
 * Adds an application the user already sent: the pasted confirmation email is
 * saved as the job snapshot, with title/company/date extracted by AI when
 * available (each value validated against the email) or supplied by the user.
 */

export const maxDuration = 30;

export async function POST(request: NextRequest) {
  try {
    const body = await parseBody(request, pastApplicationSchema);
    const { supabase, user } = await requireUser(request);

    const limit = rateLimit(rateLimitKey(["past-app-post", user.id]), 20, 60_000);
    if (!limit.ok) return json({ error: "Too many saves. Slow down a bit and try again." }, 429);

    let title = body.title;
    let company = body.company_name;
    let appliedAt = body.applied_at;

    const client = createGroqClient();
    if ((!title || !company || !appliedAt) && client) {
      const fields = await extractApplicationFields(body.email_text, client);
      title ??= fields.title;
      company ??= fields.company_name;
      appliedAt ??= fields.applied_at ? `${fields.applied_at}T00:00:00.000Z` : undefined;
    }

    const hash = await contentHash({ title, company, description: body.email_text });
    const { data: existing } = await supabase
      .from("jobs")
      .select("id")
      .eq("user_id", user.id)
      .eq("content_hash", hash)
      .limit(1)
      .maybeSingle();
    if (existing) {
      return json({ job: existing, duplicate: true }, 200);
    }

    const { data: job, error } = await supabase
      .from("jobs")
      .insert({
        user_id: user.id,
        source_platform: "manual",
        title: title ?? null,
        company_name: company ?? null,
        description: body.email_text,
        content_hash: hash,
      })
      .select()
      .single();
    if (error || !job) throw new ApiError(500, "Could not save the application");

    const jobId = (job as { id: string }).id;
    const { error: appError } = await supabase.from("applications").insert({
      job_id: jobId,
      user_id: user.id,
      status: body.status,
      applied_at: appliedAt ?? null,
    });
    if (appError) console.error("[api/applications] insert failed:", appError.code);

    const { error: eventError } = await supabase.from("application_events").insert({
      job_id: jobId,
      user_id: user.id,
      status: body.status,
    });
    if (eventError) console.error("[api/applications] event insert failed:", eventError.code);

    return json({ job }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
