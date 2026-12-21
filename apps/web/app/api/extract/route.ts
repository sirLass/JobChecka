import type { NextRequest } from "next/server";
import { corsPreflight, handleApiError, json, parseBody, requireUser } from "@/lib/api";
import { rateLimit, rateLimitKey } from "@/lib/rate-limit";
import { extractJobFields } from "@/lib/scam/extract";
import { createGroqClient } from "@/lib/scam/groq";
import { extractFieldsSchema } from "@/lib/validation";

/**
 * POST /api/extract { description }
 * AI extracts title/company/location/work type/salary from a pasted post.
 * Values are validated against the input server-side. Without Groq keys the
 * route returns empty fields (`ai: false`) and the client keeps manual entry.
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

    const fields = await extractJobFields(body.description, client);
    return json({ fields, ai: true });
  } catch (error) {
    return handleApiError(error);
  }
}
