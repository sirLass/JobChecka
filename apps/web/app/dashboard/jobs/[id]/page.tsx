import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { JobActions } from "@/components/job-actions";
import { JobEditForm } from "@/components/job-edit-form";
import { ScamCheckPanel, type ScamCheckView } from "@/components/scam-check-panel";
import { isExpired } from "@/lib/scam/dates";

export const metadata: Metadata = {
  title: "Job details",
};

// Per-user, cookie-authenticated data.
export const dynamic = "force-dynamic";

interface JobDetail {
  id: string;
  title: string | null;
  company_name: string | null;
  location: string | null;
  work_type: string | null;
  salary_text: string | null;
  description: string;
  contact_text: string | null;
  source_platform: string;
  source_url: string | null;
  content_hash: string;
  captured_at: string;
  posted_at: string | null;
  expires_at: string | null;
  posted_at_approximate: boolean;
  applications:
    | {
        status: string;
        notes: string | null;
        applied_at: string | null;
      }[]
    | null;
}

const PLATFORM_LABELS: Record<string, string> = {
  jobstreet: "JobStreet",
  indeed: "Indeed",
  manual: "Manual",
};

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  let data: unknown = null;
  let notConfigured = false;
  try {
    const supabase = await createClient();
    const { data: row } = await supabase
      .from("jobs")
      .select("*, applications(status, notes, applied_at)")
      .eq("id", id)
      .maybeSingle();
    let checkRow: ScamCheckView | null = null;
    let events: { status: string; created_at: string }[] = [];
    if (row) {
      const { data: checks } = await supabase
        .from("scam_checks")
        .select("risk_level, confidence, rules_fired, status, used_ai, result, error, created_at")
        .eq("job_id", id)
        .order("created_at", { ascending: false })
        .limit(1);
      checkRow = (checks?.[0] as unknown as ScamCheckView) ?? null;

      const { data: history } = await supabase
        .from("application_events")
        .select("status, created_at")
        .eq("job_id", id)
        .order("created_at", { ascending: false })
        .limit(20);
      events = (history ?? []) as { status: string; created_at: string }[];
    }
    data = row ? { row, check: checkRow, events } : null;
  } catch (e) {
    notConfigured = e instanceof Error && e.message.includes("NEXT_PUBLIC_SUPABASE");
    if (!notConfigured) throw e;
  }

  if (notConfigured) {
    return (
      <section className="w-full max-w-5xl">
        <Card>
          <CardContent className="p-6">
            <p className="text-sm text-zinc-700" role="alert">
              The dashboard is not connected to the database yet. Fill in <code>.env</code> at the
              repo root (apps/web/README.md) and refresh.
            </p>
          </CardContent>
        </Card>
      </section>
    );
  }

  // RLS scopes this to the owner; null here means "not yours / gone".
  if (!data) notFound();

  const { row, check, events } = data as unknown as {
    row: JobDetail;
    check: ScamCheckView | null;
    events: { status: string; created_at: string }[];
  };
  const job = row;
  const application = job.applications?.[0];
  const status = application?.status ?? "saved";

  const facts: [string, string | null][] = [
    ["Company", job.company_name],
    ["Location", job.location],
    ["Work type", job.work_type],
    ["Salary", job.salary_text],
    [
      "Posted",
      job.posted_at ? `${job.posted_at}${job.posted_at_approximate ? " (approx.)" : ""}` : null,
    ],
    ["Expires", job.expires_at],
    ["Source", PLATFORM_LABELS[job.source_platform] ?? job.source_platform],
    ["Saved at", formatDateTime(job.captured_at)],
  ];

  return (
    <section className="w-full max-w-5xl">
      <p className="mb-4 text-sm">
        <Link href="/dashboard" className="text-teal-700 underline-offset-2 hover:underline">
          ← Back to all jobs
        </Link>
      </p>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight">{job.title || "Untitled job"}</h1>
          {job.source_url ? (
            <a
              href={job.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 block truncate text-sm text-teal-700 underline-offset-2 hover:underline"
            >
              {job.source_url}
            </a>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {isExpired(job.expires_at) ? (
            <Badge className="bg-red-100 text-red-800">Expired</Badge>
          ) : null}
          <Badge
            className={status === "saved" ? "bg-zinc-100 text-zinc-800" : "bg-sky-100 text-sky-800"}
          >
            {status}
          </Badge>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        {/* Snapshot of the captured post */}
        <Card>
          <CardHeader>
            <CardTitle>Post snapshot</CardTitle>
            <CardDescription>Captured from the text you saved.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt className="font-medium text-zinc-500">{label}</dt>
                  <dd className="text-zinc-900">
                    {value || (label === "Company" || label === "Salary" ? "Not stated" : "—")}
                  </dd>
                </div>
              ))}
            </dl>

            {job.contact_text ? (
              <div className="mt-4">
                <h2 className="text-sm font-medium text-zinc-500">Contact details in post</h2>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-900">
                  {job.contact_text}
                </p>
              </div>
            ) : null}

            <div className="mt-4">
              <h2 className="text-sm font-medium text-zinc-500">Full post text</h2>
              <p className="mt-1 max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-900">
                {job.description}
              </p>
            </div>

            <JobEditForm
              job={{
                id: job.id,
                title: job.title,
                company_name: job.company_name,
                location: job.location,
                work_type: job.work_type,
                salary_text: job.salary_text,
                source_url: job.source_url,
                contact_text: job.contact_text,
                posted_at: job.posted_at,
                expires_at: job.expires_at,
              }}
            />
          </CardContent>
        </Card>

        {/* Tracking + checks sidebar */}
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Track this job</CardTitle>
              <CardDescription>Update status and your private notes.</CardDescription>
            </CardHeader>
            <CardContent>
              <JobActions
                jobId={job.id}
                initialStatus={status}
                initialNotes={application?.notes ?? ""}
              />
              {events.length > 0 ? (
                <div className="mt-4 border-t border-zinc-200 pt-3">
                  <h3 className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                    Status history
                  </h3>
                  <ol className="mt-2 flex flex-col gap-1 text-sm text-zinc-700">
                    {events.map((event, i) => (
                      <li key={`${event.created_at}-${i}`} className="flex justify-between gap-2">
                        <span className="capitalize">{event.status}</span>
                        <span className="text-xs text-zinc-500">
                          {formatDateTime(event.created_at)}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <ScamCheckPanel
            check={check}
            jobId={job.id}
            verification={{
              companyName: job.company_name ?? undefined,
              sourceUrl: job.source_url ?? undefined,
              description: job.description,
              sourcePlatform: job.source_platform,
            }}
          />
        </div>
      </div>
    </section>
  );
}
