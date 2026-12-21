import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAdminAccess } from "@/lib/admin/guard";
import { estimateCostUsd, loadAdminMetrics, summarizeAlerts } from "@/lib/admin/metrics";

export const metadata: Metadata = {
  title: "Admin overview",
};

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-zinc-900">{value}</p>
      {hint ? <p className="mt-1 text-xs text-zinc-500">{hint}</p> : null}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </section>
  );
}

export default async function AdminOverviewPage() {
  const access = await getAdminAccess();
  if (access.kind === "mfa_required") redirect("/mfa");
  if (access.kind !== "ok") notFound();

  const metrics = await loadAdminMetrics(access.context.admin);
  const alerts = summarizeAlerts(metrics);
  const priceIn = Number(process.env.AI_PRICE_INPUT_PER_MTOK ?? 0) || 0;
  const priceOut = Number(process.env.AI_PRICE_OUTPUT_PER_MTOK ?? 0) || 0;
  const spend = estimateCostUsd(
    metrics.checks.usage7d.promptTokens,
    metrics.checks.usage7d.completionTokens,
    priceIn,
    priceOut,
  );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Overview</h1>
          <p className="mt-1 text-sm text-zinc-600">
            Aggregates only. No job text, notes, or check results are shown here.
          </p>
        </div>
        <Link href="/admin/health" className="text-sm font-medium text-teal-700 underline">
          Open health checks →
        </Link>
      </div>

      {alerts.level === "warn" ? (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Attention</p>
          <ul className="mt-1 list-disc pl-5">
            {alerts.messages.map((message, i) => (
              <li key={i}>{message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <Group title="Users">
        <Stat label="Total accounts" value={metrics.users.total} />
        <Stat label="New (7d)" value={metrics.users.new7d} />
        <Stat
          label="Active DAU / WAU / MAU"
          value={`${metrics.users.dau} / ${metrics.users.wau} / ${metrics.users.mau}`}
          hint="From last-seen activity, once per day"
        />
        <Stat label="Suspended" value={metrics.users.suspended} />
      </Group>

      <Group title="Jobs captured">
        <Stat label="Total" value={metrics.jobs.total} />
        <Stat label="Last 7 days" value={metrics.jobs.last7d} />
        <Stat
          label="By source (7d)"
          value={Object.entries(metrics.jobs.bySource7d)
            .map(([source, count]) => `${source}: ${count}`)
            .join(" · ")}
        />
      </Group>

      <Group title="Scam checks">
        <Stat label="Total" value={metrics.checks.total} />
        <Stat label="Last 7 days" value={metrics.checks.last7d} />
        <Stat label="Pending / running" value={metrics.checks.pending} />
        <Stat label="Failed (7d)" value={metrics.checks.failed7d} />
        <Stat
          label="Risk (30d)"
          value={Object.entries(metrics.checks.byRisk30d)
            .map(([level, count]) => `${level}: ${count}`)
            .join(" · ")}
        />
        <Stat label="Reports pending" value={metrics.reports.pending} />
        <Stat label="Reports (7d)" value={metrics.reports.last7d} />
      </Group>

      <Group title="AI usage">
        <Stat label="AI calls today" value={metrics.checks.aiCallsToday} />
        <Stat label="AI calls (7d)" value={metrics.checks.aiCalls7d} />
        <Stat
          label="Tokens (7d)"
          value={metrics.checks.usage7d.totalTokens.toLocaleString("en-US")}
          hint={`${metrics.checks.usage7d.promptTokens.toLocaleString("en-US")} in / ${metrics.checks.usage7d.completionTokens.toLocaleString("en-US")} out`}
        />
        <Stat
          label="Est. spend (7d)"
          value={`$${spend.toFixed(2)}`}
          hint={
            priceIn || priceOut
              ? "tokens × configured per-million prices"
              : "Set AI_PRICE_INPUT_PER_MTOK / AI_PRICE_OUTPUT_PER_MTOK to price it"
          }
        />
        <Stat
          label="Avg check duration"
          value={
            metrics.checks.usage7d.avgDurationMs === null
              ? "—"
              : `${(metrics.checks.usage7d.avgDurationMs / 1000).toFixed(1)} s`
          }
        />
      </Group>

      <p className="text-xs text-zinc-500">
        Last admin action: {metrics.audit.lastActionAt ?? "none yet"} · every suspend/delete is
        recorded in the audit log.
      </p>
    </div>
  );
}
