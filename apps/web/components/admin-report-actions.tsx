"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Marks one report reviewed; the page refreshes the queue afterwards. */
export function AdminReportActions({ reportId }: { reportId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function review() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/reports/${reportId}/review`, { method: "POST" });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "Action failed.");
        return;
      }
      router.refresh();
    } catch {
      setError("Network problem.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void review()}
        disabled={busy}
        className="self-start rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium hover:border-teal-600 hover:text-teal-700 disabled:opacity-50"
      >
        {busy ? "Saving…" : "Mark reviewed"}
      </button>
      {error ? (
        <span className="text-xs text-red-700" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
