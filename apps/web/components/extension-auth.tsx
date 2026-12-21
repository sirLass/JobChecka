"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

/**
 * Hands the current Supabase session to the Chrome extension.
 *
 * Opened by the extension popup as /extension-auth#ext=<extension id>.
 * The page reads the cookie session with the browser client and sends
 * { access_token, refresh_token, expires_at, email } to the extension via
 * chrome.runtime.sendMessage (allowed by externally_connectable).
 */

type Status = "working" | "done" | "error" | "signed-out" | "no-extension";

interface ChromeLike {
  runtime?: {
    id?: string;
    sendMessage?: (
      extensionId: string,
      message: unknown,
      callback: (response: unknown) => void,
    ) => void;
  };
}

export function ExtensionAuth() {
  const [status, setStatus] = useState<Status>("working");
  const [message, setMessage] = useState("Connecting the extension to your account…");

  useEffect(() => {
    let cancelled = false;

    async function handoff() {
      const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const extensionId = params.get("ext");
      if (!extensionId) {
        setStatus("error");
        setMessage("Open this page from the JobSafe Tracker extension popup.");
        return;
      }

      const chromeApi = (window as Window & { chrome?: ChromeLike }).chrome;
      const sendMessage = chromeApi?.runtime?.sendMessage;
      if (!sendMessage) {
        setStatus("no-extension");
        setMessage(
          "The JobSafe Tracker extension is not installed in this browser, or it could not be reached.",
        );
        return;
      }

      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { data } = await supabase.auth.getSession();
      const session = data.session;
      if (!session) {
        if (!cancelled) {
          setStatus("signed-out");
          setMessage("Sign in to the dashboard first, then reopen this page from the extension.");
        }
        return;
      }

      sendMessage(
        extensionId,
        {
          type: "AUTH_SESSION",
          session: {
            access_token: session.access_token,
            refresh_token: session.refresh_token,
            // Supabase reports seconds; the extension normalizes to ms.
            expires_at: session.expires_at,
            email: session.user.email,
          },
        },
        (response: unknown) => {
          if (cancelled) return;
          const ok = (response as { ok?: boolean } | undefined)?.ok === true;
          setStatus(ok ? "done" : "error");
          setMessage(
            ok
              ? "The extension is signed in. You can close this tab."
              : "The extension did not accept the session. Try again from the popup.",
          );
        },
      );
    }

    handoff().catch((error: unknown) => {
      if (cancelled) return;
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const tone =
    status === "done"
      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
      : status === "working"
        ? "border-zinc-200 bg-white text-zinc-700"
        : "border-amber-300 bg-amber-50 text-amber-900";

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-12">
      <h1 className="text-xl font-bold tracking-tight">Connect the extension</h1>
      <p className={`mt-4 rounded-md border p-4 text-sm ${tone}`} role="status">
        {message}
      </p>
      {status === "signed-out" ? (
        <Link
          href="/login"
          className="mt-4 text-sm font-medium text-teal-700 underline underline-offset-2"
        >
          Go to sign in
        </Link>
      ) : null}
      <p className="mt-8 text-xs text-zinc-500">
        Only your session token is shared with the extension. It is stored in the extension&apos;s
        local storage and never sent anywhere except your JobSafe server.
      </p>
    </div>
  );
}
