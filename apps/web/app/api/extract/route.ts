import type { NextRequest } from "next/server";
import { corsPreflight, handleApiError, json, parseBody, requireUser } from "@/lib/api";
import { rateLimit, rateLimitKey } from "@/lib/rate-limit";
import { extractApplicationFields } from "@/lib/scam/extract-application";
import { extractJobFields } from "@/lib/scam/extract";
import { createGroqClient } from "@/lib/scam/groq";
import { extractFieldsSchema } from "@/lib/validation";

/**
 * POST /api/extract { description, kind? }
 * AI extracts fields from a pasted post (`job_post`) or a confirmation email
 * (`application_email`). Values are validated against the input server-side.
 * Without Groq keys the route returns empty fields (`ai: false`) and the
 * client keeps manual entry.
 */

export const maxDuration = 30;

export function OPTIONS() {
  return corsPreflight();
}

export async function POST(request: NextRequest) {
  try {
    const body = await parseBody(request, extractFieldsSchema);
    const { user } = await requireUser(request);

    const limit = rateLimit(rateLimitKey(["extract-post", user.id]), 20, 60_000);
    if (!limit.ok) {
      return json({ error: "Too many requests. Try again in a minute." }, 429);
    }

    const client = createGroqClient();
    if (!client) return json({ fields: {}, ai: false });

    const fields =
      body.kind === "application_email"
        ? await extractApplicationFields(body.description, client)
        : await extractJobFields(
            body.description,
            client,
            body.pasted_at ? new Date(`${body.pasted_at}T00:00:00Z`) : new Date(),
          );
    return json({ fields, ai: true });
  } catch (error) {
    return handleApiError(error);
  }
}
