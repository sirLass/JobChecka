"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Suspend/unsuspend and delete buttons for one account.
 * Calls the admin-only API routes; every action is audited server-side.
 */
export function AdminUserActions({ userId, suspended }: { userId: string; suspended: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(path: string, init: RequestInit): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(path, init);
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

  function toggleSuspend() {
    const next = !suspended;
    const question = next
      ? "Suspend this account? The user is signed out everywhere and cannot sign in."
      : "Unsuspend this account?";
    if (!window.confirm(question)) return;
    void call(`/api/admin/users/${userId}/suspend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ suspended: next }),
    });
  }

  function remove() {
    if (
      !window.confirm("Delete this account and ALL of its data permanently? This cannot be undone.")
    ) {
      return;
    }
    void call(`/api/admin/users/${userId}`, { method: "DELETE" });
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={toggleSuspend}
          disabled={busy}
          className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium hover:border-amber-500 hover:text-amber-700 disabled:opacity-50"
        >
          {suspended ? "Unsuspend" : "Suspend"}
        </button>
        <button
          type="button"
          onClick={remove}
          disabled={busy}
          className="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium hover:border-red-500 hover:text-red-700 disabled:opacity-50"
        >
          Delete
        </button>
      </div>
      {error ? (
        <span className="text-xs text-red-700" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
