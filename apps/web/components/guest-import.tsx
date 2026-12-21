"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { clearGuestJobs, loadGuestJobs, type GuestJob } from "@/lib/guest-store";

/**
 * After sign-in, ask before moving browser-local guest jobs into the account
 * (PRD 5.8). Each job goes through the normal authenticated POST /api/jobs, so
 * duplicates and limits still apply. Nothing moves without the user's click.
 */
export function GuestImport() {
  const router = useRouter();
  const [jobs, setJobs] = useState<GuestJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setJobs(loadGuestJobs(window.localStorage));
  }, []);

  if (jobs.length === 0) return null;

  async function importAll(): Promise<void> {
    setBusy(true);
    setMessage(null);
    let imported = 0;
    for (const job of jobs) {
      try {
        const res = await fetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source_platform: "manual",
            title: job.title,
            company_name: job.company,
            description: job.description,
            source_url: job.sourceUrl,
            posted_at: job.postedAt,
            expires_at: job.expiresAt,
          }),
        });
        if (res.ok) imported += 1;
      } catch {
        // Keep going; report the count below.
      }
    }
    clearGuestJobs(window.localStorage);
    setJobs([]);
    setBusy(false);
    setMessage(`${imported} of ${jobs.length} guest job(s) moved into your account.`);
    router.refresh();
  }

  function discard(): void {
    clearGuestJobs(window.localStorage);
    setJobs([]);
  }

  return (
    <div className="mb-6 rounded-md border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900">
      <p className="font-medium">
        You have {jobs.length} job{jobs.length === 1 ? "" : "s"} saved in this browser from guest
        mode.
      </p>
      <p className="mt-1">Move {jobs.length === 1 ? "it" : "them"} into your account?</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void importAll()} disabled={busy}>
          {busy ? "Moving…" : "Move into my account"}
        </Button>
        <Button size="sm" variant="outline" onClick={discard} disabled={busy}>
          Discard
        </Button>
      </div>
      {message ? (
        <p className="mt-1 text-xs" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
