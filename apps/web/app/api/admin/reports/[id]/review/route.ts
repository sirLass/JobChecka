import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, handleApiError, json } from "@/lib/api";
import { requireAdmin, writeAuditLog } from "@/lib/admin/guard";

/**
 * POST /api/admin/reports/:id/review
 * Marks a user report as reviewed (admin moderation queue, PRD 5.5). The
 * report's identity keys are what get triaged; job content is never shown.
 */

const uuid = z.uuid();

export async function POST(_request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!uuid.safeParse(id).success) throw new ApiError(404, "Not found");

    const { user, admin } = await requireAdmin();

    const { data: report, error: lookupError } = await admin
      .from("reports")
      .select("id, user_id, reviewed_at")
      .eq("id", id)
      .maybeSingle();
    if (lookupError || !report) throw new ApiError(404, "Not found");
    const row = report as { id: string; user_id: string; reviewed_at: string | null };
    if (row.reviewed_at) return json({ ok: true, already: true });

    const { error } = await admin
      .from("reports")
      .update({ reviewed_at: new Date().toISOString(), reviewed_by: user.id })
      .eq("id", id);
    if (error) throw new ApiError(500, "Could not update the report");

    await writeAuditLog(admin, {
      admin_id: user.id,
      action: "review_report",
      target_user_id: row.user_id,
    });

    return json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
