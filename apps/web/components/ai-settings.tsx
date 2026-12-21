"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export type AiConsent = "granted" | "declined" | null;

/**
 * Consent (PRD 8.1) + per-user AI toggle (PRD 5.3).
 * Consent is required before any AI call; declining keeps rules-only mode.
 */
export function AiSettings({
  initialEnabled,
  initialConsent,
}: {
  initialEnabled: boolean;
  initialConsent: AiConsent;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [consent, setConsent] = useState<AiConsent>(initialConsent);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function post(path: string, body: unknown): Promise<{ ok: boolean; data: unknown }> {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setMessage(data?.error ?? "Could not save the setting.");
        return { ok: false, data };
      }
      router.refresh();
      return { ok: true, data };
    } catch {
      setMessage("Network problem. Please try again.");
      return { ok: false, data: null };
    } finally {
      setBusy(false);
    }
  }

  async function chooseConsent(next: "granted" | "declined") {
    const result = await post("/api/settings/ai-consent", { consent: next });
    if (!result.ok) return;
    setConsent(next);
    if (next === "declined") setEnabled(false);
    setMessage(
      next === "granted" ? "AI explanations allowed." : "Rules-only mode. You can allow AI later.",
    );
  }

  async function toggle() {
    const next = !enabled;
    const result = await post("/api/settings/ai-checks", { enabled: next });
    if (!result.ok) return;
    setEnabled(next);
    setMessage(
      next ? "AI explanations are on." : "AI explanations are off. Rules checks still run.",
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {consent !== "granted" ? (
        <>
          <p className="text-sm text-zinc-700">
            AI explanations send the pasted post text to our server and to Groq, our AI provider.
            Your name and email are never sent. Without AI you still get the instant rules check and
            can save and track jobs manually.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void chooseConsent("granted")}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              Allow AI explanations
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void chooseConsent("declined")}
              className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
            >
              Keep rules only
            </button>
          </div>
          {consent === "declined" ? (
            <p className="text-xs text-zinc-600">
              Rules-only is on now. You can allow AI at any time.
            </p>
          ) : null}
        </>
      ) : (
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-zinc-900">AI explanations</p>
            <p className="mt-1 text-sm text-zinc-600">
              Adds a deeper explanation with tool checks (sender domain, domain age, link lookup,
              warning lists). Turning this off sends nothing to the AI provider.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="AI explanations"
            disabled={busy}
            onClick={() => void toggle()}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${
              enabled
                ? "bg-teal-700 text-white hover:bg-teal-800"
                : "border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100"
            }`}
          >
            {busy ? "Saving…" : enabled ? "On" : "Off"}
          </button>
        </div>
      )}
      {message ? (
        <p className="text-xs text-zinc-600" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
