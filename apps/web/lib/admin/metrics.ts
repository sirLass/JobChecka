/**
 * Aggregate metrics for the admin dashboard (PRD 5.6). Every query is
 * server-side with the service role and returns counts or token sums only:
 * never job text, notes, or check results.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export interface UsageRow {
  prompt_tokens: number | null;
  completion_tokens: number | null;
  duration_ms: number | null;
}

export interface UsageSummary {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  avgDurationMs: number | null;
}

/** Pure token/duration aggregation (unit tested). */
export function sumUsage(rows: UsageRow[]): UsageSummary {
  let promptTokens = 0;
  let completionTokens = 0;
  let durationTotal = 0;
  let durationCount = 0;
  for (const row of rows) {
    promptTokens += row.prompt_tokens ?? 0;
    completionTokens += row.completion_tokens ?? 0;
    if (typeof row.duration_ms === "number") {
      durationTotal += row.duration_ms;
      durationCount += 1;
    }
  }
  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    avgDurationMs: durationCount > 0 ? Math.round(durationTotal / durationCount) : null,
  };
}

/**
 * Rough spend estimate: tokens × per-million prices. Prices are configured
 * (model prices change often), default 0 so the page shows tokens honestly
 * instead of inventing a cost.
 */
export function estimateCostUsd(
  promptTokens: number,
  completionTokens: number,
  inputPerMTok: number,
  outputPerMTok: number,
): number {
  return (promptTokens / 1_000_000) * inputPerMTok + (completionTokens / 1_000_000) * outputPerMTok;
}

export interface AdminMetrics {
  users: {
    total: number;
    suspended: number;
    new7d: number;
    dau: number;
    wau: number;
    mau: number;
  };
  jobs: { total: number; last7d: number; bySource7d: Record<string, number> };
  checks: {
    total: number;
    last7d: number;
    pending: number;
    failed7d: number;
    byRisk30d: Record<string, number>;
    aiCallsToday: number;
    aiCalls7d: number;
    usage7d: UsageSummary;
  };
  reports: { pending: number; last7d: number };
  audit: { lastActionAt: string | null };
}

type CountQuery = PromiseLike<{ count: number | null; error: unknown }>;

async function count(query: CountQuery): Promise<number> {
  const { count: value } = await query;
  return value ?? 0;
}

function daysAgo(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

function startOfUtcDay(now: Date): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  ).toISOString();
}

/** Job sources tracked in v1 (shared JobSource). */
const SOURCES = ["jobstreet", "indeed", "manual"] as const;
const RISK_LEVELS = ["low_signals", "caution", "high_risk"] as const;

export async function loadAdminMetrics(
  admin: SupabaseClient,
  now = new Date(),
): Promise<AdminMetrics> {
  const since1d = daysAgo(now, 1);
  const since7d = daysAgo(now, 7);
  const since30d = daysAgo(now, 30);
  const today = startOfUtcDay(now);

  const [
    usersTotal,
    usersSuspended,
    usersNew7d,
    dau,
    wau,
    mau,
    jobsTotal,
    jobs7d,
    checksTotal,
    checks7d,
    checksPending,
    checksFailed7d,
    aiToday,
    ai7d,
    reportsPending,
    reports7d,
  ] = await Promise.all([
    count(admin.from("profiles").select("id", { count: "exact", head: true })),
    count(
      admin.from("profiles").select("id", { count: "exact", head: true }).eq("status", "suspended"),
    ),
    count(
      admin
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .gte("created_at", since7d),
    ),
    count(
      admin
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .gte("last_seen_at", since1d),
    ),
    count(
      admin
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .gte("last_seen_at", since7d),
    ),
    count(
      admin
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .gte("last_seen_at", since30d),
    ),
    count(admin.from("jobs").select("id", { count: "exact", head: true })),
    count(
      admin.from("jobs").select("id", { count: "exact", head: true }).gte("captured_at", since7d),
    ),
    count(admin.from("scam_checks").select("id", { count: "exact", head: true })),
    count(
      admin
        .from("scam_checks")
        .select("id", { count: "exact", head: true })
        .gte("created_at", since7d),
    ),
    count(
      admin
        .from("scam_checks")
        .select("id", { count: "exact", head: true })
        .in("status", ["pending", "running"]),
    ),
    count(
      admin
        .from("scam_checks")
        .select("id", { count: "exact", head: true })
        .eq("status", "failed")
        .gte("created_at", since7d),
    ),
    count(
      admin
        .from("scam_checks")
        .select("id", { count: "exact", head: true })
        .eq("used_ai", true)
        .gte("created_at", today),
    ),
    count(
      admin
        .from("scam_checks")
        .select("id", { count: "exact", head: true })
        .eq("used_ai", true)
        .gte("created_at", since7d),
    ),
    count(
      admin.from("reports").select("id", { count: "exact", head: true }).is("reviewed_at", null),
    ),
    count(
      admin.from("reports").select("id", { count: "exact", head: true }).gte("created_at", since7d),
    ),
  ]);

  const bySource7d: Record<string, number> = {};
  for (const source of SOURCES) {
    bySource7d[source] = await count(
      admin
        .from("jobs")
        .select("id", { count: "exact", head: true })
        .eq("source_platform", source)
        .gte("captured_at", since7d),
    );
  }

  const byRisk30d: Record<string, number> = {};
  for (const level of RISK_LEVELS) {
    byRisk30d[level] = await count(
      admin
        .from("scam_checks")
        .select("id", { count: "exact", head: true })
        .eq("risk_level", level)
        .gte("created_at", since30d),
    );
  }

  // Token sums: PostgREST has no aggregate, so fetch the 7-day AI rows (capped)
  // and sum in code. 5,000 rows is far beyond current beta volume.
  const { data: usageRows } = await admin
    .from("scam_checks")
    .select("prompt_tokens, completion_tokens, duration_ms")
    .eq("used_ai", true)
    .gte("created_at", since7d)
    .limit(5000);

  const { data: lastAudit } = await admin
    .from("admin_audit_log")
    .select("created_at")
    .order("created_at", { ascending: false })
    .limit(1);

  return {
    users: { total: usersTotal, suspended: usersSuspended, new7d: usersNew7d, dau, wau, mau },
    jobs: { total: jobsTotal, last7d: jobs7d, bySource7d },
    checks: {
      total: checksTotal,
      last7d: checks7d,
      pending: checksPending,
      failed7d: checksFailed7d,
      byRisk30d,
      aiCallsToday: aiToday,
      aiCalls7d: ai7d,
      usage7d: sumUsage((usageRows ?? []) as UsageRow[]),
    },
    reports: { pending: reportsPending, last7d: reports7d },
    audit: {
      lastActionAt: (lastAudit?.[0] as { created_at?: string } | undefined)?.created_at ?? null,
    },
  };
}

export interface AlertSummary {
  level: "ok" | "warn";
  messages: string[];
}

/**
 * Threshold checks surfaced on /admin/health. Sending these by email is an
 * external integration; the dashboard banner is the codeable part.
 */
export function summarizeAlerts(
  metrics: AdminMetrics,
  thresholds = { failedChecks7d: 5, pendingChecks: 25, aiCallsToday: 200 },
): AlertSummary {
  const messages: string[] = [];
  if (metrics.checks.failed7d > thresholds.failedChecks7d) {
    messages.push(
      `${metrics.checks.failed7d} checks failed in the last 7 days (threshold ${thresholds.failedChecks7d}).`,
    );
  }
  if (metrics.checks.pending > thresholds.pendingChecks) {
    messages.push(
      `${metrics.checks.pending} checks pending (threshold ${thresholds.pendingChecks}) - check the worker.`,
    );
  }
  if (metrics.checks.aiCallsToday > thresholds.aiCallsToday) {
    messages.push(
      `${metrics.checks.aiCallsToday} AI calls today (threshold ${thresholds.aiCallsToday}) - review the daily cap and spend.`,
    );
  }
  return { level: messages.length > 0 ? "warn" : "ok", messages };
}
