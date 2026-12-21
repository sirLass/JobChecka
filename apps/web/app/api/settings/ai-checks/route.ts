import type { NextRequest } from "next/server";
import { ApiError, handleApiError, json, parseBody, requireUser } from "@/lib/api";
import { aiChecksSchema } from "@/lib/validation";

/**
 * POST /api/settings/ai-checks { enabled: boolean }
 * Per-user AI explanation toggle. Stored on the profile through a
 * security-definer function; users have no direct table access.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await parseBody(request, aiChecksSchema);
    const { supabase } = await requireUser();
    const { data, error } = await supabase.rpc("set_ai_checks_enabled", {
      enabled: body.enabled,
    });
    if (error) throw new ApiError(500, "Could not save the setting");
    return json({ enabled: data === true });
  } catch (error) {
    return handleApiError(error);
  }
}
