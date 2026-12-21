/**
 * Admin access control (PRD 5.6): membership in `admin_users`, checked on the
 * server for every /admin page and API call. Non-admins get a 404 so the area's
 * existence is not revealed. Admin actions are written to `admin_audit_log`.
 */

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { ApiError, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";

export interface AdminContext {
  user: User;
  /** User-session client (MFA state, cookie auth). */
  supabase: SupabaseClient;
  /** Service-role client: bypasses RLS for admin-only reads/writes. */
  admin: SupabaseClient;
}

export type AdminAccess =
  { kind: "ok"; context: AdminContext } | { kind: "mfa_required" } | { kind: "denied" };

/** Full access state, for pages that render an explanation instead of a 404. */
export async function getAdminAccess(): Promise<AdminAccess> {
  let supabase: SupabaseClient;
  let user: User;
  try {
    ({ supabase, user } = await requireUser());
  } catch {
    return { kind: "denied" };
  }

  const admin = createAdminClient();
  if (!admin) return { kind: "denied" };

  const { data: membership } = await admin
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership) return { kind: "denied" };

  // If the admin enrolled MFA, the session must have completed it (aal2).
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
    return { kind: "mfa_required" };
  }

  return { kind: "ok", context: { user, supabase, admin } };
}

/** API guard: throws 404 for non-admins, 403 when MFA is pending. */
export async function requireAdmin(): Promise<AdminContext> {
  const access = await getAdminAccess();
  if (access.kind === "mfa_required") {
    throw new ApiError(403, "Complete two-factor authentication first");
  }
  if (access.kind !== "ok") throw new ApiError(404, "Not found");
  return access.context;
}

export interface AuditEntry {
  admin_id: string;
  action: "suspend_user" | "unsuspend_user" | "delete_user" | "review_report";
  target_user_id: string | null;
}

/** Every user-specific admin action is logged (PRD 5.6 access control). */
export async function writeAuditLog(admin: SupabaseClient, entry: AuditEntry): Promise<void> {
  const { error } = await admin.from("admin_audit_log").insert(entry);
  if (error) {
    // Never block the action itself, but make the missing audit visible in logs.
    console.error("[admin] audit log write failed:", error.code);
  }
}
