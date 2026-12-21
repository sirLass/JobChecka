# @jobsafe/web — Dashboard + API (Phases 1–4)

Next.js App Router dashboard for **JobSafe Tracker**: sign in, save jobs by
pasting the post or capturing from the Chrome extension, track application
status, see a rules-based scam check with quoted evidence plus an AI
explanation, export or delete your data.
Companion to `DOCUMENTATION/IMPLEMENTATION_PLAN.md` (Phases 1–4) and the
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
   (`0001_phase1_schema.sql`, `0002_phase3_extension_capture.sql`,
   `0003_phase4_ai_checks.sql`) in the SQL editor of the dev project (tables,
   indexes, triggers, and RLS policies).
4. **Allow the auth redirect** — Supabase Dashboard → Authentication → URL
   Configuration → add `http://localhost:3000/**` to Redirect URLs (and your
   production URL when deployed).
5. **Run** the dashboard:
   ```
   pnpm install
   pnpm dev:web        # http://localhost:3000
   ```
   Typecheck / lint / build: `pnpm typecheck` / `pnpm lint` / `pnpm build:web`.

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

Saving a job (paste **or** extension capture) runs the deterministic rules engine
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
| POST             | `/api/reports`                 | Scam / false-alarm / helpful feedback (internal)        |
| GET              | `/api/extension/config`        | Public adapter kill switches + Supabase public config   |
| GET              | `/api/export?format=csv\|json` | Download your data                                      |
| DELETE           | `/api/account`                 | Permanently delete the account (cascades)               |

All routes require auth (cookies, or Bearer token for the extension), validate
with Zod, cap description at 20,000 chars, and apply a per-user rate limit
(in-memory brake; durable store for the hard caps comes in Phase 5). `/api/*`
also answers CORS preflight for the Chrome extension.

## Deliberately NOT in Phases 1–4

- Admin dashboard and analytics (Phase 5, plan 10.5)
- Monitoring, backups, load tests, beta program, Chrome Web Store listing (Phase 5)
- Durable (cross-instance) rate limiting and the AI queue on a hosted service:
  checks run post-response via Next `after()`; see DOCUMENTATION/phase-4-status.md
