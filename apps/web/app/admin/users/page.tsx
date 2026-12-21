import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getAdminAccess } from "@/lib/admin/guard";
import { AdminUserActions } from "@/components/admin-user-actions";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Admin users",
};

const PER_PAGE = 20;
const SEARCH_PAGE_SIZE = 100;
const SEARCH_MAX_PAGES = 10;

interface UserRow {
  user: User;
  status: string;
  lastSeenAt: string | null;
  jobs: number;
  checks: number;
}

/**
 * Emails live in the auth schema, not PostgREST, so search goes through the
 * admin API page by page (capped). Fine at beta scale; note for >1k users.
 */
async function listUsers(
  admin: SupabaseClient,
  q: string | undefined,
  page: number,
): Promise<User[]> {
  if (!q) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: PER_PAGE });
    return data?.users ?? [];
  }
  const matches: User[] = [];
  for (let p = 1; p <= SEARCH_MAX_PAGES; p++) {
    const { data } = await admin.auth.admin.listUsers({ page: p, perPage: SEARCH_PAGE_SIZE });
    const users = data?.users ?? [];
    matches.push(...users.filter((u) => u.email?.toLowerCase().includes(q)));
    if (users.length < SEARCH_PAGE_SIZE || matches.length >= PER_PAGE) break;
  }
  return matches.slice(0, PER_PAGE);
}

function tally(rows: { user_id?: string }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.user_id) continue;
    counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1);
  }
  return counts;
}

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const access = await getAdminAccess();
  if (access.kind === "mfa_required") redirect("/mfa");
  if (access.kind !== "ok") notFound();

  const params = await searchParams;
  const q = params.q?.trim().toLowerCase() || undefined;
  const page = Math.max(1, Number(params.page) || 1);
  const { admin } = access.context;

  const users = await listUsers(admin, q, page);
  const ids = users.map((user) => user.id);

  let rows: UserRow[] = users.map((user) => ({
    user,
    status: "active",
    lastSeenAt: null,
    jobs: 0,
    checks: 0,
  }));

  if (ids.length > 0) {
    const [profiles, jobs, checks] = await Promise.all([
      admin.from("profiles").select("id, status, last_seen_at").in("id", ids),
      admin.from("jobs").select("user_id").in("user_id", ids).limit(10_000),
      admin.from("scam_checks").select("user_id").in("user_id", ids).limit(10_000),
    ]);
    const profileById = new Map(
      ((profiles.data ?? []) as { id: string; status: string; last_seen_at: string | null }[]).map(
        (profile) => [profile.id, profile],
      ),
    );
    const jobCounts = tally((jobs.data ?? []) as { user_id?: string }[]);
    const checkCounts = tally((checks.data ?? []) as { user_id?: string }[]);

    rows = users.map((user) => ({
      user,
      status: profileById.get(user.id)?.status ?? "active",
      lastSeenAt: profileById.get(user.id)?.last_seen_at ?? null,
      jobs: jobCounts.get(user.id) ?? 0,
      checks: checkCounts.get(user.id) ?? 0,
    }));
  }

  const pageQuery = (target: number) => `?page=${target}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Users</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Account metadata only: email, dates, counts, status. Job posts and notes are never shown
          here.
        </p>
      </div>

      <form method="get" className="flex flex-wrap gap-2">
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search by email…"
          className="w-full max-w-xs rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
        />
        <button
          type="submit"
          className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium hover:bg-zinc-100"
        >
          Search
        </button>
        {q ? (
          <Link
            href="/admin/users"
            className="rounded-md px-3 py-2 text-sm text-zinc-600 hover:bg-zinc-100"
          >
            Clear
          </Link>
        ) : null}
      </form>

      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="px-3 py-2 font-medium">Email / id</th>
              <th className="px-3 py-2 font-medium">Signed up</th>
              <th className="px-3 py-2 font-medium">Last active</th>
              <th className="px-3 py-2 font-medium">Jobs</th>
              <th className="px-3 py-2 font-medium">Checks</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-zinc-500">
                  No accounts found.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.user.id} className="border-b border-zinc-100 last:border-0">
                  <td className="px-3 py-2">
                    <div className="font-medium text-zinc-900">{row.user.email ?? "—"}</div>
                    <div className="font-mono text-[11px] text-zinc-500">{row.user.id}</div>
                  </td>
                  <td className="px-3 py-2 text-zinc-700">
                    {row.user.created_at ? formatDateTime(row.user.created_at) : "—"}
                  </td>
                  <td className="px-3 py-2 text-zinc-700">
                    {row.lastSeenAt ? formatDateTime(row.lastSeenAt) : "—"}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{row.jobs}</td>
                  <td className="px-3 py-2 tabular-nums">{row.checks}</td>
                  <td className="px-3 py-2">
                    <span
                      className={
                        row.status === "suspended"
                          ? "rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800"
                          : "rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800"
                      }
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <AdminUserActions userId={row.user.id} suspended={row.status === "suspended"} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!q ? (
        <div className="flex items-center justify-between text-sm">
          <Link
            href={pageQuery(Math.max(1, page - 1))}
            aria-disabled={page <= 1}
            className={
              page <= 1
                ? "pointer-events-none rounded-md px-3 py-1.5 text-zinc-400"
                : "rounded-md px-3 py-1.5 hover:bg-zinc-100"
            }
          >
            ← Previous
          </Link>
          <span className="text-zinc-500">Page {page}</span>
          <Link href={pageQuery(page + 1)} className="rounded-md px-3 py-1.5 hover:bg-zinc-100">
            Next →
          </Link>
        </div>
      ) : (
        <p className="text-xs text-zinc-500">
          Search scans up to {SEARCH_MAX_PAGES * SEARCH_PAGE_SIZE} accounts; results are capped at{" "}
          {PER_PAGE}.
        </p>
      )}
    </div>
  );
}
