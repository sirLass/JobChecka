import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, handleApiError, json } from "@/lib/api";
import { requireAdmin, writeAuditLog } from "@/lib/admin/guard";

/**
 * DELETE /api/admin/users/:id
 *
 * Deletes an account on request (cascades to all of its data via the auth.users
 * foreign keys). Admin-only; audited. Admins cannot delete themselves here.
 */

const uuid = z.uuid();

export async function DELETE(_request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!uuid.safeParse(id).success) throw new ApiError(404, "Not found");

    const { user, admin } = await requireAdmin();
    if (id === user.id) throw new ApiError(400, "You cannot delete your own admin account here");

    const { data: target, error: lookupError } = await admin.auth.admin.getUserById(id);
    if (lookupError || !target.user) throw new ApiError(404, "Not found");

    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) throw new ApiError(500, "Could not delete the account");

    // Audit row survives the target's deletion (target_user_id is not an FK).
    await writeAuditLog(admin, {
      admin_id: user.id,
      action: "delete_user",
      target_user_id: id,
    });

    return json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
