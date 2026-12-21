import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, handleApiError, json, parseBody } from "@/lib/api";
import { requireAdmin, writeAuditLog } from "@/lib/admin/guard";
import { adminSuspendSchema } from "@/lib/validation";

/**
 * POST /api/admin/users/:id/suspend { suspended: boolean }
 *
 * Suspends by banning the account at the Supabase auth level (the session
 * stops working) and mirroring the state in profiles. Admin-only; audited.
 */

const uuid = z.uuid();

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!uuid.safeParse(id).success) throw new ApiError(404, "Not found");

    const body = await parseBody(request, adminSuspendSchema);
    const { user, admin } = await requireAdmin();
    if (id === user.id) throw new ApiError(400, "You cannot suspend your own account");

    const { data: target, error: lookupError } = await admin.auth.admin.getUserById(id);
    if (lookupError || !target.user) throw new ApiError(404, "Not found");

    // ~100 years ban = suspended; "none" lifts it.
    const { error } = await admin.auth.admin.updateUserById(id, {
      ban_duration: body.suspended ? "876000h" : "none",
    });
    if (error) throw new ApiError(500, "Could not update the account");

    const { error: profileError } = await admin
      .from("profiles")
      .update({ status: body.suspended ? "suspended" : "active" })
      .eq("id", id);
    if (profileError) console.error("[admin] profile status update failed:", profileError.code);

    await writeAuditLog(admin, {
      admin_id: user.id,
      action: body.suspended ? "suspend_user" : "unsuspend_user",
      target_user_id: id,
    });

    return json({ ok: true, suspended: body.suspended });
  } catch (error) {
    return handleApiError(error);
  }
}
