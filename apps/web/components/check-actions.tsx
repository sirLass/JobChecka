"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type FeedbackKind = "helpful" | "false_alarm" | "scam";

const FEEDBACK: { kind: FeedbackKind; label: string; sent: string }[] = [
  { kind: "helpful", label: "Helpful", sent: "Thanks — noted as helpful." },
  {
    kind: "false_alarm",
    label: "Warning was wrong",
    sent: "Noted. This feeds the evaluation set.",
  },
  { kind: "scam", label: "Report scam", sent: "Report saved for review." },
];

/**
 * Check actions on the job detail page: re-run and feedback buttons
 * (PRD 5.3 / 5.5). Feedback goes to POST /api/reports, never shown publicly.
 */
export function CheckActions({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function rerun() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}/check`, { method: "POST" });
      if (res.ok) {
        setMessage("Check queued. The result appears here when it finishes.");
        router.refresh();
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setMessage(data?.error ?? "Could not re-run the check.");
      }
    } catch {
      setMessage("Network problem. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function feedback(kind: FeedbackKind, sent: string) {
    setMessage(null);
    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, job_id: jobId }),
      });
      setMessage(res.ok ? sent : "Could not save the feedback.");
    } catch {
      setMessage("Network problem. Please try again.");
    }
  }

  return (
    <div className="flex flex-col gap-2 border-t border-zinc-200 pt-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={rerun}
          disabled={busy}
          className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:border-teal-700 hover:text-teal-800 disabled:opacity-50"
        >
          {busy ? "Queueing…" : "Re-run check"}
        </button>
        {FEEDBACK.map((item) => (
          <button
            key={item.kind}
            type="button"
            onClick={() => void feedback(item.kind, item.sent)}
            className="rounded-md border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 hover:border-teal-700 hover:text-teal-800"
          >
            {item.label}
          </button>
        ))}
      </div>
      {message ? (
        <p className="text-xs text-zinc-600" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
