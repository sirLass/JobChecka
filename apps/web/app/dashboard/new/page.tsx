import type { Metadata } from "next";
import { JobForm } from "@/components/job-form";

export const metadata: Metadata = {
  title: "Add a job",
};

const PREFILL_KEYS = [
  "title",
  "company_name",
  "location",
  "work_type",
  "salary_text",
  "source_url",
] as const;

/**
 * Paste/manual form. The extension can pre-fill metadata here when it could
 * not read a post's description (site layout changed): only short fields go in
 * the URL, never the post body or contact details.
 */
export default async function NewJobPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const initial: Record<string, string> = {};
  for (const key of PREFILL_KEYS) {
    const value = sp[key];
    if (typeof value === "string" && value.trim()) initial[key] = value.slice(0, 500);
  }

  return (
    <section className="mx-auto w-full max-w-2xl">
      <h1 className="mb-2 text-xl font-bold tracking-tight">Add a job</h1>
      <p className="mb-6 text-sm text-zinc-600">
        Paste the job post text below. Only this post is saved — nothing is read in the background.
        A rules-based scam check runs automatically the moment it is saved.
      </p>
      <p className="mb-6 text-sm">
        <a
          href="/dashboard/past"
          className="font-medium text-teal-700 underline-offset-2 hover:underline"
        >
          Already applied somewhere? Add a past application from a confirmation email →
        </a>
      </p>
      <JobForm initial={initial} />
    </section>
  );
}
