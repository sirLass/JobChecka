# @jobsafe/web — Dashboard + API (Phases 1–5)

Next.js App Router dashboard for **JobSafe Tracker**: sign in, save jobs by
pasting the post or capturing from the Chrome extension, track application
status, see a rules-based scam check with quoted evidence plus an AI
explanation, export or delete your data.
Companion to `DOCUMENTATION/IMPLEMENTATION_PLAN.md` (Phases 1–5) and the
Supabase runbook `DOCUMENTATION/supabase-setup.md`.

## Stack

- **Next 16** (App Router, Turbopack, `proxy.ts` for session refresh + redirects)
- **Tailwind CSS v4**, shadcn-style local components (`components/ui/`)
- **Supabase** (`@supabase/ssr` cookie sessions, magic-link auth, RLS everywhere)
- **Zod 4** validation on every API route + per-user rate limiting
- **Rule engine** (Phase 2): `lib/scam/` — deterministic, no AI, unit tested
  against `eval/dataset`
- **AI explanation** (Phase 4): Groq tool calling + code-side validation
  (`lib/scam/groq.ts`, `tools.ts`, `validate.ts`, `process-check.ts`)

## Quick start

1. **Create the Supabase dev project** — follow `DOCUMENTATION/supabase-setup.md`
   (dev + prod projects, email auth on).
2. **Fill in the root `.env`** (single source for the whole repo; modeled by
   `.env.example`):
   ```
   NEXT_PUBLIC_SUPABASE_URL=...
   NEXT_PUBLIC_SUPABASE_ANON_KEY=...
   SUPABASE_SERVICE_ROLE_KEY=...   # needed for self-service account deletion
   ```
   `next.config.mjs` loads these from the repo root; real `process.env` wins if set.
3. **Apply the schema** — run the migrations in order
   (`0001_phase1_schema.sql` through `0007_phase5_job_dates.sql`) in the SQL
   editor of the dev project (tables, indexes, triggers, and RLS policies). Then seed
   your admin account:
   ```sql
   insert into admin_users (user_id) select id from auth.users where email = 'you@example.com';
   ```
4. **Allow the auth redirect** — Supabase Dashboard → Authentication → URL
   Configuration → add `http://localhost:3000/**` to Redirect URLs (and your
   production URL when deployed).
5. **Run** the dashboard:
   ```
   pnpm install
   pnpm dev:web        # http://localhost:3000
   ```
   Typecheck / lint / build: `pnpm typecheck` / `pnpm lint` / `pnpm build:web`.
   E2E smoke tests (Playwright): `pnpm --filter @jobsafe/web test:e2e`.

## What to test (Phase 1 exit criteria)

- Open the site on **phone and desktop** → you land on login, magic link email arrives
- **Add a job** (paste a post) → redirected to the detail page with the snapshot
- Change **status** and **notes** on the detail page → survive reload
- **Filters and search** on the list (source, status, text)
- **Export** CSV + JSON from Settings
- **Delete all jobs** and **delete account** (needs `SUPABASE_SERVICE_ROLE_KEY`)

## RLS tests

`apps/web/scripts/rls-test.mjs` signs up two throwaway users and verifies user B
cannot read/change/delete user A's rows (and cannot forge A's `user_id`).

```
node apps/web/scripts/rls-test.mjs
```

Dev-project auth settings required to run: **Confirm email = OFF**, new users
allowed. With `SUPABASE_SERVICE_ROLE_KEY` set it also cleans up the users.
Exit code 0 → all attacks blocked.

## Scam checks (Phases 2–4)

Saving a job (dashboard paste or the extension side panel) runs the deterministic rules engine
immediately and writes a `scam_checks` row. If `GROQ_API_KEY` + `GROQ_MODEL` are
set, the post is also queued for a background AI explanation with tool calls
(email/website match, RDAP domain age, Safe Browsing lookup, warning lists,
community report counts); otherwise the check stays rules-only.

The job detail page shows the verdict — `Warning signs found` / `Some warning
signs` / `No red flags found` — with the exact quoted evidence per rule, the AI
red flags (each validated against the post text in code), official verification
links (SEC, DMW, JobStreet safety guide), the standard limits statement,
feedback buttons, and a re-run button. The engine never calls anything "safe"
and never accuses a company.

- `POST /api/jobs` → returns `{ job, check, status }` (rules now, AI queued)
- `GET /api/jobs/:id` → returns `{ job, check }` (latest check row)
- `POST /api/jobs/:id/check` → enqueue a (re-)check; `GET` → poll it
- Rules + combiner: `lib/scam/rules.ts`, `lib/scam/score.ts`
- Salary sanity: `lib/scam/salary.ts` + `lib/scam/salary-reference.json`
  (role-family bands in monthly PHP; only offers > 2× ceiling get flagged)
- AI layer: `lib/scam/groq.ts` (loop), `tools.ts` (tool defs/impls),
  `validate.ts` (guardrails), `process-check.ts` (cache, cap, worker)
- Verification links: `lib/verification/links.ts`
- Tuning/eval: `pnpm eval` (repo root) runs `eval/run-eval.ts` over
  `eval/dataset` and prints recall / legit-high-risk numbers. Report-only.

Rule outputs per job are stored in `scam_checks.rules_fired` (JSONB); the AI
explanation is stored in `result` after validation.

## API endpoints (implemented through Phase 4)

| Method           | Path                           | Purpose                                                 |
| ---------------- | ------------------------------ | ------------------------------------------------------- |
| POST             | `/api/auth/magic-link`         | Request a sign-in email (rate limited)                  |
| GET              | `/auth/callback`               | Exchange the one-time code for a session                |
| POST             | `/auth/signout`                | Clear the session cookies                               |
| GET/POST/DELETE  | `/api/jobs`                    | List (filters/page) · create · delete ALL               |
| GET/PATCH/DELETE | `/api/jobs/:id`                | Detail (with latest check) · edit/status/notes · delete |
| GET/POST         | `/api/jobs/:id/check`          | Poll the latest check · enqueue a (re-)check            |
| POST             | `/api/extract`                 | AI field extraction from a pasted post (validated)      |
| POST             | `/api/reports`                 | Scam / false-alarm / helpful feedback (internal)        |
| GET              | `/api/extension/config`        | Public Supabase config + approved capture sites (none)  |
| POST             | `/api/admin/users/:id/suspend` | Admin: suspend/unsuspend (auth ban + audit log)         |
| DELETE           | `/api/admin/users/:id`         | Admin: delete an account (audit log)                    |
| GET              | `/api/export?format=csv\|json` | Download your data                                      |
| DELETE           | `/api/account`                 | Permanently delete the account (cascades)               |

All routes require auth (cookies, or Bearer token for the extension), validate
with Zod, cap description at 20,000 chars, and apply a per-user rate limit
(in-memory brake; durable store for the hard caps comes in Phase 5). `/api/*`
also answers CORS preflight for the Chrome extension.

## Admin dashboard (Phase 5)

`/admin` (overview), `/admin/users` (account metadata, suspend/delete),
`/admin/reports` (moderation queue), `/admin/health` (queue, failures, audit
trail, alert thresholds), `/mfa` (TOTP setup). Access is server-checked
membership in `admin_users`; non-admins get a 404. Enrolled admins must reach
`aal2` (verified 2FA) before using it. Admins see metadata only - never job
posts, notes, or check results - and every account action is written to
`admin_audit_log`.

## Security posture

- Nonce-based CSP set in `proxy.ts` (all scripts/styles nonced; no inline
  styles or raw HTML injection in the app).
- RLS on every user table; service-role keys are server-only.
- API routes validate with Zod, cap input sizes, rate limit per user, and never
  echo request content in errors or logs.

## Guest mode (PRD 5.8)

The public `/try` page works without an account: the deterministic rules run in
your browser, warnings and verification links appear immediately, and AI is
opt-in with consent (server-enforced 3 checks/day per IP; sign in for 20).
Up to five results can be saved in this browser only; after you sign in, the
dashboard asks before moving them into your account. Guest jobs never reach the
server unless you import them.

OCR for screenshots runs on-device too: `apps/web/scripts/copy-ocr-assets.mjs`
copies Tesseract's worker/WASM/traineddata into `public/tesseract` before
`dev`/`build` (gitignored, no CDN at runtime).

## Not yet done (launch items)

- Real Supabase/Groq/Safe Browsing keys and a deployed environment
- Backups/restore test, load test, account-deletion E2E on a live DB
- Chrome Web Store listing, legal review/NPC registration, beta program
- Monitoring/uptime wiring and email delivery for health alerts
