"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * TOTP two-factor setup/verification for admin accounts (plan 10.5).
 * Enroll in any authenticator app, then verify the 6-digit code; the admin
 * guard requires aal2 once a factor is enrolled.
 */

interface TotpFactor {
  id: string;
  friendly_name?: string;
  status: string;
}

interface EnrollData {
  factorId: string;
  secret: string;
  uri: string;
}

export function MfaSetup() {
  const router = useRouter();
  const supabase = useMemo(() => {
    try {
      return createClient();
    } catch {
      return null;
    }
  }, []);

  const [level, setLevel] = useState("aal1");
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [enroll, setEnroll] = useState<EnrollData | null>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [{ data: aal }, { data: list }] = await Promise.all([
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      supabase.auth.mfa.listFactors(),
    ]);
    setLevel(aal?.currentLevel ?? "aal1");
    setFactors(
      (list?.totp ?? []).map((factor) => ({
        id: factor.id,
        friendly_name: factor.friendly_name,
        status: factor.status,
      })),
    );
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  async function startEnroll() {
    if (!supabase) return;
    setBusy(true);
    setMessage(null);
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "JobSafe admin",
    });
    setBusy(false);
    if (error || !data) {
      setMessage(error?.message ?? "Could not start enrollment.");
      return;
    }
    setEnroll({ factorId: data.id, secret: data.totp.secret, uri: data.totp.uri });
  }

  async function verify(factorId: string) {
    if (!supabase) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setMessage("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setMessage(null);
    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
      factorId,
    });
    if (challengeError || !challenge) {
      setBusy(false);
      setMessage(challengeError?.message ?? "Could not start the challenge.");
      return;
    }
    const { error } = await supabase.auth.mfa.verify({
      factorId,
      challengeId: challenge.id,
      code: code.trim(),
    });
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setCode("");
    setEnroll(null);
    await load();
    router.refresh();
    setMessage("Two-factor verified for this session.");
  }

  if (!supabase) {
    return (
      <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        Supabase is not configured in this build, so 2FA cannot be managed here.
      </p>
    );
  }

  const verifiedFactor = factors.find((factor) => factor.status === "verified");

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-zinc-700">
        Session assurance level:{" "}
        <span className="font-semibold">{level === "aal2" ? "aal2 (2FA verified)" : "aal1"}</span>
      </p>

      {verifiedFactor ? (
        level === "aal2" ? (
          <p className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
            2FA is active and verified for this session.
          </p>
        ) : (
          <div className="rounded-md border border-zinc-200 bg-white p-4">
            <p className="text-sm font-medium">Enter your 2FA code to continue</p>
            <div className="mt-2 flex gap-2">
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="123456"
                className="w-32 rounded-md border border-zinc-300 px-3 py-2 text-sm tracking-widest focus:border-teal-700 focus:outline-none"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void verify(verifiedFactor.id)}
                className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {busy ? "Verifying…" : "Verify"}
              </button>
            </div>
          </div>
        )
      ) : enroll ? (
        <div className="rounded-md border border-zinc-200 bg-white p-4">
          <p className="text-sm font-medium">Add this account to your authenticator app</p>
          <p className="mt-2 text-xs text-zinc-500">Setup key (type it into the app):</p>
          <code className="mt-1 block break-all rounded bg-zinc-100 p-2 font-mono text-xs">
            {enroll.secret}
          </code>
          <p className="mt-2 text-xs text-zinc-500">Or open this URI if your app accepts one:</p>
          <code className="mt-1 block break-all rounded bg-zinc-100 p-2 font-mono text-[11px]">
            {enroll.uri}
          </code>
          <div className="mt-3 flex gap-2">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="123456"
              className="w-32 rounded-md border border-zinc-300 px-3 py-2 text-sm tracking-widest focus:border-teal-700 focus:outline-none"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void verify(enroll.factorId)}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {busy ? "Verifying…" : "Finish setup"}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void startEnroll()}
          className="self-start rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
        >
          {busy ? "Starting…" : "Enable two-factor authentication"}
        </button>
      )}

      {message ? (
        <p className="text-sm text-zinc-700" role="status">
          {message}
        </p>
      ) : null}
      <p className="text-xs text-zinc-500">
        Admins with 2FA enrolled must verify it before using the admin area. Recovery: use your
        authenticator backup or reset the factor from the Supabase dashboard.
      </p>
    </div>
  );
}
