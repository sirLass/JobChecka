import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminAccess } from "@/lib/admin/guard";
import { SignOutButton } from "@/components/sign-out-button";

export const metadata: Metadata = {
  title: "Admin",
};

// Membership + MFA state come from the request's session.
export const dynamic = "force-dynamic";

const NAV = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/health", label: "Health" },
  { href: "/mfa", label: "Security" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const access = await getAdminAccess();

  // Non-admins cannot tell the area exists (PRD 5.6).
  if (access.kind === "denied") notFound();

  if (access.kind === "mfa_required") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 text-center">
        <h1 className="text-xl font-bold tracking-tight">Two-factor authentication required</h1>
        <p className="mt-2 text-sm text-zinc-600">
          This admin session needs a verified second factor before it can continue.
        </p>
        <Link href="/mfa" className="mt-4 text-sm font-medium text-teal-700 underline">
          Verify your 2FA code
        </Link>
      </main>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <Link href="/admin" className="text-base font-bold tracking-tight">
            JobSafe Tracker <span className="font-normal text-zinc-500">/ Admin</span>
          </Link>
          <nav aria-label="Admin" className="flex flex-wrap items-center gap-1 text-sm">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-md px-3 py-2 hover:bg-zinc-100"
              >
                {item.label}
              </Link>
            ))}
            <Link href="/dashboard" className="rounded-md px-3 py-2 hover:bg-zinc-100">
              Back to app
            </Link>
            <SignOutButton />
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
      <footer className="border-t border-zinc-200 bg-white py-4 text-center text-xs text-zinc-500">
        Admin area · aggregate metrics and account metadata only · every user action is audited
      </footer>
    </div>
  );
}
