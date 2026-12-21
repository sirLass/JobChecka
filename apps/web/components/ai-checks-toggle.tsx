"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Per-user AI explanation toggle. Turning it off keeps the instant rules
 * check and stops any AI/tool work (no cost, no post text sent to Groq).
 */
export function AiChecksToggle({ initialEnabled }: { initialEnabled: boolean }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function toggle() {
    const next = !enabled;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/settings/ai-checks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      const data = (await res.json().catch(() => null)) as {
        enabled?: boolean;
        error?: string;
      } | null;
      if (res.ok) {
        setEnabled(data?.enabled ?? next);
        setMessage(
          next
            ? "AI explanations are on."
            : "AI explanations are off. Rules checks still run instantly.",
        );
        router.refresh();
      } else {
        setMessage(data?.error ?? "Could not save the setting.");
      }
    } catch {
      setMessage("Network problem. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-zinc-900">AI explanations</p>
          <p className="mt-1 text-sm text-zinc-600">
            Adds a deeper explanation with tool checks (sender domain, domain age, link lookup,
            warning lists). The rules check always runs; turning this off sends nothing to the AI
            provider.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="AI explanations"
          disabled={busy}
          onClick={toggle}
          className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${
            enabled
              ? "bg-teal-700 text-white hover:bg-teal-800"
              : "border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100"
          }`}
        >
          {busy ? "Saving…" : enabled ? "On" : "Off"}
        </button>
      </div>
      {message ? (
        <p className="text-xs text-zinc-600" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
