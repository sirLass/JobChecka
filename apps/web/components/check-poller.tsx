"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Polls GET /api/jobs/:id/check while a background check is pending and
 * refreshes the server-rendered panel when it finishes (PRD 5.2.1: the result
 * appears without a manual refresh).
 */
export function CheckPoller({ jobId, status }: { jobId: string; status?: string }) {
  const router = useRouter();
  const active = status === "pending" || status === "running";

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/jobs/${jobId}/check`);
        if (!res.ok) return;
        const data = (await res.json()) as { check?: { status?: string } | null };
        const next = data.check?.status;
        if (!cancelled && (next === "done" || next === "failed")) {
          clearInterval(timer);
          router.refresh();
        }
      } catch {
        // Transient network errors: keep polling until the window ends.
      }
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, jobId, router]);

  if (!active) return null;
  return (
    <p className="text-xs text-amber-700" role="status">
      Checking in the background… this panel updates itself.
    </p>
  );
}
