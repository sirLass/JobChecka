import type { NextRequest } from "next/server";
import { ApiError, handleApiError, json, parseBody, requireUser } from "@/lib/api";
import { aiConsentSchema } from "@/lib/validation";

/**
 * POST /api/settings/ai-consent { consent: "granted" | "declined" }
 * Explicit consent before the first AI call (PRD 8.1). Declining turns the
 * AI toggle off; the rules check keeps working either way.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await parseBody(request, aiConsentSchema);
    const { supabase } = await requireUser();
    const { data, error } = await supabase.rpc("set_ai_consent", { consent: body.consent });
    if (error) throw new ApiError(500, "Could not save your choice");
    return json({ consent: data });
  } catch (error) {
    return handleApiError(error);
  }
}
