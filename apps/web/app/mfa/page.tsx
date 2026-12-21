import type { Metadata } from "next";
import { MfaSetup } from "@/components/mfa-setup";

export const metadata: Metadata = {
  title: "Two-factor authentication",
};

export default function MfaPage() {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-12">
      <h1 className="text-xl font-bold tracking-tight">Two-factor authentication</h1>
      <p className="mt-1 mb-6 text-sm text-zinc-600">
        Admin accounts use a time-based code from an authenticator app.
      </p>
      <MfaSetup />
    </main>
  );
}
