import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAdminAccess } from "@/lib/admin/guard";
import { AdminReportActions } from "@/components/admin-report-actions";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Admin reports",
};

const KINDS = ["scam", "false_alarm", "helpful"] as const;

interface ReportRow {
  id: string;
  kind: string;
  reason: string | null;
  company_key: string | null;
  domain_key: string | null;
  contact_key: string | null;
  job_id: string | null;
  created_at: string;
  reviewed_at: string | null;
}

const KIND_LABELS: Record<string, string> = {
  scam: "Reported scam",
  false_alarm: "Warning was wrong",
  helpful: "Helpful",
};

const KIND_CLASSES: Record<string, string> = {
  scam: "bg-red-100 text-red-800",
  false_alarm: "bg-amber-100 text-amber-800",
  helpful: "bg-emerald-100 text-emerald-800",
};

export default async function AdminReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; reviewed?: string }>;
}) {
  const access = await getAdminAccess();
  if (access.kind === "mfa_required") redirect("/mfa");
  if (access.kind !== "ok") notFound();

  const params = await searchParams;
  const kind = KINDS.find((value) => value === params.kind);
  const showReviewed = params.reviewed === "1";

  let query = access.context.admin
    .from("reports")
    .select(
      "id, kind, reason, company_key, domain_key, contact_key, job_id, created_at, reviewed_at",
    )
    .order("created_at", { ascending: false })
    .limit(100);
  if (kind) query = query.eq("kind", kind);
  query = showReviewed ? query.not("reviewed_at", "is", null) : query.is("reviewed_at", null);

  const { data } = await query;
  const rows = (data ?? []) as ReportRow[];

  const filterUrl = (opts: { kind?: string; reviewed?: boolean }) => {
    const usp = new URLSearchParams();
    if (opts.kind) usp.set("kind", opts.kind);
    if (opts.reviewed) usp.set("reviewed", "1");
    const s = usp.toString();
    return s ? `/admin/reports?${s}` : "/admin/reports";
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Reports</h1>
        <p className="mt-1 text-sm text-zinc-600">
          User-submitted scam reports and false-alarm feedback. Identity keys only; job content is
          not shown.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link
          href={filterUrl({ reviewed: showReviewed })}
          className={`rounded-full px-3 py-1 ${!kind ? "bg-zinc-900 text-white" : "border border-zinc-300 hover:bg-zinc-100"}`}
        >
          All kinds
        </Link>
        {KINDS.map((value) => (
          <Link
            key={value}
            href={filterUrl({ kind: value, reviewed: showReviewed })}
            className={`rounded-full px-3 py-1 ${kind === value ? "bg-zinc-900 text-white" : "border border-zinc-300 hover:bg-zinc-100"}`}
          >
            {KIND_LABELS[value] ?? value}
          </Link>
        ))}
        <span className="mx-2 text-zinc-300">|</span>
        <Link
          href={filterUrl({ kind })}
          className={`rounded-full px-3 py-1 ${!showReviewed ? "bg-zinc-900 text-white" : "border border-zinc-300 hover:bg-zinc-100"}`}
        >
          Queue
        </Link>
        <Link
          href={filterUrl({ kind, reviewed: true })}
          className={`rounded-full px-3 py-1 ${showReviewed ? "bg-zinc-900 text-white" : "border border-zinc-300 hover:bg-zinc-100"}`}
        >
          Reviewed
        </Link>
      </div>

      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="px-3 py-2 font-medium">Kind</th>
              <th className="px-3 py-2 font-medium">Identity keys</th>
              <th className="px-3 py-2 font-medium">Reason</th>
              <th className="px-3 py-2 font-medium">Created</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-zinc-500">
                  {showReviewed ? "No reviewed reports yet." : "The queue is empty."}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-b border-zinc-100 align-top last:border-0">
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${KIND_CLASSES[row.kind] ?? "bg-zinc-100 text-zinc-700"}`}
                    >
                      {KIND_LABELS[row.kind] ?? row.kind}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-xs text-zinc-700">
                    {[row.company_key, row.domain_key, row.contact_key]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </td>
                  <td className="max-w-72 px-3 py-2 text-zinc-700">{row.reason ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-zinc-700">
                    {formatDateTime(row.created_at)}
                  </td>
                  <td className="px-3 py-2 text-xs text-zinc-600">
                    {row.reviewed_at ? `Reviewed ${formatDateTime(row.reviewed_at)}` : "Unreviewed"}
                  </td>
                  <td className="px-3 py-2">
                    {row.reviewed_at ? null : <AdminReportActions reportId={row.id} />}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-zinc-500">
        Showing up to 100 reports. Triage informs rules, prompts, and the evaluation set; reports
        are never shown publicly.
      </p>
    </div>
  );
}
