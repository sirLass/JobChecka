import type { NextRequest } from "next/server";
import { extractContacts, formatContacts, type CheckResult } from "@jobsafe/shared";
import { corsPreflight, handleApiError, json, parseBody } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { runRules } from "@/lib/scam/rules";
import { combineRisk } from "@/lib/scam/score";
import { createGroqClient } from "@/lib/scam/groq";
import { extractJobFields } from "@/lib/scam/extract";
import { createToolContext, runAiCheck, type CheckJob } from "@/lib/scam/process-check";
import { createToolImpls } from "@/lib/scam/tools";
import { createAdminClient } from "@/lib/supabase/admin";
import { guestCheckSchema } from "@/lib/validation";

/**
 * POST /api/guest/check (PRD 5.8 guest mode)
 *
 * No account, no persistence: nothing from this request is stored in the
 * database. Rules always run (server-side too, as defense in depth). AI runs
 * only with explicit consent, and only within a server-enforced 3/day per IP.
 * The client also runs the rules locally; this endpoint is what costs money,
 * so the cap lives here.
 */

export const maxDuration = 60;

const GUEST_AI_PER_DAY = 3;
const DAY_MS = 86_400_000;
const GUEST_UUID = "00000000-0000-0000-0000-000000000000";

export function OPTIONS() {
  return corsPreflight();
}

/** Best-effort caller identity. On Vercel the first x-forwarded-for hop is set by the edge. */
function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

export async function POST(request: NextRequest) {
  try {
    const body = await parseBody(request, guestCheckSchema);
    const ip = clientIp(request);

    // Short-window burst brake before any work.
    const burst = rateLimit(`guest-check:${ip}`, 10, 60_000);
    if (!burst.ok) {
      return json({ error: "Too many checks. Wait a minute and try again." }, 429);
    }

    const ruleHits = runRules({
      title: body.title,
      company: body.company_name,
      description: body.description,
      contact: formatContacts(extractContacts(body.description)),
      salaryText: body.salary_text,
      sourceUrl: body.source_url,
    });
    const level = combineRisk(ruleHits);

    const client = createGroqClient();
    let fields = {};
    let ai: { usedAi: boolean; result: CheckResult; remaining: number } | null = null;
    let aiRemaining: number | null = null;
    let aiFailed = false;

    if (body.ai_consent && client) {
      const budget = rateLimit(`guest-ai:${ip}`, GUEST_AI_PER_DAY, DAY_MS);
      aiRemaining = budget.remaining;
      if (!budget.ok) {
        aiRemaining = 0;
      } else {
        try {
          fields = await extractJobFields(body.description, client);
          const job: CheckJob = {
            id: GUEST_UUID,
            user_id: GUEST_UUID,
            title: body.title ?? null,
            company_name: body.company_name ?? null,
            description: body.description,
            contact_text: formatContacts(extractContacts(body.description)) ?? null,
            salary_text: body.salary_text ?? null,
            source_url: body.source_url ?? null,
            content_hash: "",
          };
          const outcome = await runAiCheck(job, ruleHits, {
            client,
            toolImpls: createToolImpls(createToolContext(createAdminClient())),
          });
          ai = { usedAi: outcome.usedAi, result: outcome.result, remaining: budget.remaining };
        } catch {
          // AI failures must never hide the rules result.
          aiFailed = true;
        }
      }
    }

    return json({
      rules: { level, hits: ruleHits },
      fields,
      ai,
      aiConfigured: Boolean(client),
      aiRemaining,
      aiFailed,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
