import type { Metadata } from "next";
import { GuestChecker } from "@/components/guest-checker";

export const metadata: Metadata = {
  title: "Try the check",
};

export default function TryPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-xl font-bold tracking-tight">Try the check</h1>
        <p className="mt-2 text-sm text-zinc-600">
          Paste a job post or read a screenshot. No account needed: the rules run in your browser
          and up to five results can be kept in this browser only.
        </p>
      </header>
      <GuestChecker />
    </main>
  );
}
