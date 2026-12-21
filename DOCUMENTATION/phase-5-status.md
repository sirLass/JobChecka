# Phase 5 Status — Hardening, Admin Dashboard, Launch

**Status: codeable work complete, checks green. Launch steps remain user-only.**
Phase 5 of `DOCUMENTATION/IMPLEMENTATION_PLAN.md` (Sections 10.1, 10.5).

## What shipped

### Owner/admin dashboard (plan 10.5)

- **Migration `0004_phase5_admin.sql`**: `profiles` (status, last_seen_at),
  `admin_users`, `admin_audit_log`, AI usage columns on `scam_checks`
  (`prompt_tokens`, `completion_tokens`, `duration_ms`), RLS with no user
  policies, a signup trigger that creates profiles, and a security-definer
  `touch_last_seen()` function (daily activity, no access to `status`).
- **Server-side guard** (`lib/admin/guard.ts`): membership checked on every
  `/admin` page and API call; non-admins get a 404 so the area is invisible.
  Once an admin enrolls TOTP, the session must reach `aal2` or access is blocked.
- **Pages**: `/admin` (users, jobs by source, checks by status/risk, AI calls,
  tokens, estimated spend, average duration), `/admin/users` (search by email,
  pagination, per-user counts, suspend/unsuspend/delete), `/admin/health`
  (queue backlog, failures, adapter capture health, audit trail, threshold
  alerts), `/mfa` (TOTP enroll/verify).
- **API actions**: `POST /api/admin/users/:id/suspend` (bans at the auth level
  via `ban_duration`, mirrors `profiles.status`), `DELETE /api/admin/users/:id`.
  Both are admin-only, refuse self-targeting, and write to the audit log.
- **AI accounting**: the Groq loop accumulates provider token usage and duration;
  the worker stores them per check. Spend is estimated from configurable prices
  (`AI_PRICE_INPUT_PER_MTOK` / `AI_PRICE_OUTPUT_PER_MTOK`).
- **Privacy text** updated (settings page and privacy-policy draft): admins see
  account metadata only, never job content.

### Hardening (plan 10.1)

- **CSP**: the web app sends a nonce-based Content-Security-Policy from
  `proxy.ts` (`script-src 'self' 'nonce-…' 'strict-dynamic'`,
  `object-src 'none'`, `frame-ancestors 'none'`, Supabase-only `connect-src`).
  Verified at runtime: every script carries the nonce, and the app has no
  inline styles or `dangerouslySetInnerHTML`. Static pages were made dynamic
  (`app/layout.tsx`), which nonces require.
- **Extension CSP**: explicit `script-src 'self'; object-src 'none'` in the
  generated manifest; no remote code anywhere in the bundle.
- **Dependency audit**: `pnpm audit --prod` reports no known vulnerabilities.
- **Logging review**: every `console.*` in app code logs an error code or
  message only - no post text, emails, or tokens. API errors never echo body
  content.
- **Secrets**: root `.env` only, gitleaks still enforced in CI.
- **Next.js security upgrade**: 16.4.3 → 16.5.3 (`experimental.agentUpgrade`).

### PRD gap-closing (dashboard/product review)

- **Job list risk badge + risk filter** (PRD 5.3): `jobs.latest_risk_level`,
  `latest_check_status`, `latest_check_at` are kept in sync by a trigger on
  `scam_checks`, so badges are instant and the filter is a plain indexed
  equality (`0005_phase5_prd_gaps.sql`).
- **AI-check toggle** in Settings (PRD 5.3): `profiles.ai_checks_enabled` with
  security-definer get/set functions; the worker skips AI work when off (rules
  still run, nothing is sent to the AI provider).
- **Status history** on the job detail page (PRD 5.3): `application_events`
  rows are written on every status change (and seeded for existing rows), shown
  in the detail sidebar, and included in the JSON/CSV export.
- **Verification shortcuts completed** (PRD 5.4): SEC, DMW (abroad posts),
  "[company] scam" and "[company] reviews" searches, domain registration
  lookup (RDAP) when the post names a company domain, platform safety guide,
  DOLE fallback; duplicates removed, capped at 5.
- **Admin report moderation queue** (PRD 5.5): `/admin/reports` lists
  unreviewed/reviewed scam, false-alarm, and helpful feedback with identity keys
  and reason; "Mark reviewed" writes `reviewed_at`/`reviewed_by` and an audit
  entry.
- **AI consent** (PRD 8.1): `profiles.ai_consent` + security-definer functions;
  the worker refuses AI work until the user grants consent, and declining turns
  the AI toggle off (rules still run). Settings and the side panel show the
  choice.
- **Past applications** (PRD 5.3): `/dashboard/past` accepts a confirmation
  email, optionally extracts title/company/date with AI (validated against the
  email), and saves the job with an `applied` application + history event.
- **Multi-post and link-only handling** (PRD 5.1): a paste that is just a URL
  is rejected with "paste the post"; a paste with several hiring headers or
  separators shows a picker so only one post is checked.
- **Edit job fields** from the job detail page (PRD 5.3 actions).
- **Extension icons** generated and wired into the manifest (store asset base),
  and `tools/import-warning-list.mjs` converts a manually downloaded official
  CSV list into reviewed SQL inserts for `warning_lists`.

> After this work, PRD v0.2 (user edit) removed page capture for
> JobStreet/Indeed in favor of a paste/screenshot extension. The capture code
> was removed accordingly; see `phase-3-status.md`.

### PRD v0.2 completion (guest mode + saved dates)

- **Saved fields** (PRD 5.1): posted/expiration dates plus an approximate
  marker (`0007`). AI extraction keeps a date only when the post states it,
  converts relative phrases ("5d ago") from the paste date and marks them
  approximate, and never guesses an expiration date. The detail page shows
  "Not stated" defaults and an "Expired" badge only for a known past date; all
  fields are editable; CSV export includes the dates.
- **Guest mode** (PRD 5.8): public `/try` page. Rules run in the browser (the
  deterministic engine is client-safe), warnings and verification links need no
  account, AI is opt-in with consent and a server-enforced 3/day per IP
  (`POST /api/guest/check`), and up to 5 results are kept in `localStorage` only
  - the server stores nothing. The dashboard asks before importing guest jobs
    after sign-in. Guests get no sync/export/reports.
    Design note: guest mode lives on `/try` in the web app (which now also does
    on-device screenshot OCR); the extension side panel remains sign-in-only.

## Checks

- `pnpm typecheck` / `lint` / `format:check` ✅
- `pnpm test` ✅ (new: admin metrics/usage/alert helpers)
- `pnpm build:web` ✅ (all routes dynamic, `/admin*` and `/mfa` built)
- `pnpm build:extension` ✅
- Runtime CSP check against `next start`: header present, 13 nonced elements,
  zero inline style tags/attributes on the login page.

## Still open (needs real accounts / deployment / people)

1. Apply migrations `0001`-`0007`, seed `admin_users`, enable TOTP - needs Supabase.
2. Backups/restore test, account-deletion end-to-end check, load test of the
   check endpoint - need a deployed environment.
3. Chrome Web Store listing (icons, screenshots, privacy disclosures),
   domain/store-name check, legal review + NPC registration, support mailbox.
4. Beta with 20-50 users, survey, and triage of every false alarm.
5. Monitoring wiring (Sentry without post content, uptime check) and email
   delivery for the health alerts (the dashboard banner exists; email is an
   external provider decision).

## Known follow-ups (documented, not done)

- Playwright E2E: the smoke suite runs (`pnpm --filter @jobsafe/web test:e2e`);
  authenticated flows still need a seeded test database.
- One-click capture for specifically permitted sites only (PRD 5.1 "later";
  requires written approval and the remote switch).
- AI mode for `eval/run-eval.ts` (manual runs once a Groq key exists).
- Durable (cross-instance) rate limiting; the current limiter is per-instance.
