import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getAdminAccess } from "@/lib/admin/guard";
import { estimateCostUsd, loadAdminMetrics, summarizeAlerts } from "@/lib/admin/metrics";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Admin health",
};

interface FailedCheck {
  id: string;
  job_id: string;
  error: string | null;
  created_at: string;
}

interface PendingCheck {
  id: string;
  job_id: string;
  status: string;
  attempts: number | null;
  created_at: string;
}

interface AuditRow {
  id: string;
  admin_id: string;
  action: string;
  target_user_id: string | null;
  created_at: string;
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
          <tr>
            {head.map((cell) => (
              <th key={cell} className="px-3 py-2 font-medium">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export default async function AdminHealthPage() {
  const access = await getAdminAccess();
  if (access.kind === "mfa_required") redirect("/mfa");
  if (access.kind !== "ok") notFound();

  const { admin } = access.context;
  const metrics = await loadAdminMetrics(admin);
  const alerts = summarizeAlerts(metrics);
  const priceIn = Number(process.env.AI_PRICE_INPUT_PER_MTOK ?? 0) || 0;
  const priceOut = Number(process.env.AI_PRICE_OUTPUT_PER_MTOK ?? 0) || 0;
  const spend = estimateCostUsd(
    metrics.checks.usage7d.promptTokens,
    metrics.checks.usage7d.completionTokens,
    priceIn,
    priceOut,
  );

  const [failed, pending, audit] = await Promise.all([
    admin
      .from("scam_checks")
      .select("id, job_id, error, created_at")
      .eq("status", "failed")
      .order("created_at", { ascending: false })
      .limit(10),
    admin
      .from("scam_checks")
      .select("id, job_id, status, attempts, created_at")
      .in("status", ["pending", "running"])
      .order("created_at", { ascending: false })
      .limit(10),
    admin
      .from("admin_audit_log")
      .select("id, admin_id, action, target_user_id, created_at")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  const failedRows = (failed.data ?? []) as FailedCheck[];
  const pendingRows = (pending.data ?? []) as PendingCheck[];
  const auditRows = (audit.data ?? []) as AuditRow[];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Health</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Queue backlog, failures, AI spend, and the audit trail. No post content is shown.
        </p>
      </div>

      <div
        className={
          alerts.level === "warn"
            ? "rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
            : "rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900"
        }
      >
        {alerts.level === "warn" ? (
          <>
            <p className="font-semibold">Threshold alerts</p>
            <ul className="mt-1 list-disc pl-5">
              {alerts.messages.map((message, i) => (
                <li key={i}>{message}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>All monitored thresholds are within range.</p>
        )}
      </div>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Pending / running checks", metrics.checks.pending],
          ["Failed checks (7d)", metrics.checks.failed7d],
          ["AI calls (7d)", metrics.checks.aiCalls7d],
          ["Est. AI spend (7d)", `$${spend.toFixed(2)}`],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-lg border border-zinc-200 bg-white p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Captures by source (7d)
        </h2>
        <p className="text-sm text-zinc-700">
          {Object.entries(metrics.jobs.bySource7d)
            .map(([source, count]) => `${source}: ${count}`)
            .join(" · ") || "No captures yet."}
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          A source stuck at 0 while others have captures usually means a broken adapter layout.
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Recent failed checks
        </h2>
        <Table head={["Check", "Job", "Error", "When"]}>
          {failedRows.length === 0 ? (
            <tr>
              <td colSpan={4} className="px-3 py-4 text-center text-zinc-500">
                No failures.
              </td>
            </tr>
          ) : (
            failedRows.map((row) => (
              <tr key={row.id} className="border-b border-zinc-100 last:border-0">
                <td className="px-3 py-2 font-mono text-[11px]">{row.id}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.job_id}</td>
                <td className="px-3 py-2 text-zinc-700">{row.error ?? "unknown"}</td>
                <td className="px-3 py-2 text-zinc-700">{formatDateTime(row.created_at)}</td>
              </tr>
            ))
          )}
        </Table>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Queue backlog
        </h2>
        <Table head={["Check", "Job", "Status", "Attempts", "When"]}>
          {pendingRows.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-3 py-4 text-center text-zinc-500">
                The queue is empty.
              </td>
            </tr>
          ) : (
            pendingRows.map((row) => (
              <tr key={row.id} className="border-b border-zinc-100 last:border-0">
                <td className="px-3 py-2 font-mono text-[11px]">{row.id}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.job_id}</td>
                <td className="px-3 py-2">{row.status}</td>
                <td className="px-3 py-2 tabular-nums">{row.attempts ?? 0}</td>
                <td className="px-3 py-2 text-zinc-700">{formatDateTime(row.created_at)}</td>
              </tr>
            ))
          )}
        </Table>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Admin audit log
        </h2>
        <Table head={["Action", "Admin", "Target", "When"]}>
          {auditRows.length === 0 ? (
            <tr>
              <td colSpan={4} className="px-3 py-4 text-center text-zinc-500">
                No admin actions yet.
              </td>
            </tr>
          ) : (
            auditRows.map((row) => (
              <tr key={row.id} className="border-b border-zinc-100 last:border-0">
                <td className="px-3 py-2 font-medium">{row.action}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.admin_id}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{row.target_user_id ?? "—"}</td>
                <td className="px-3 py-2 text-zinc-700">{formatDateTime(row.created_at)}</td>
              </tr>
            ))
          )}
        </Table>
      </section>
    </div>
  );
}
