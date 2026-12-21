# Phase 4 Status — AI Explanations with Groq Tool Calling

**Status: code complete, checks green.** Phase 4 of `DOCUMENTATION/IMPLEMENTATION_PLAN.md`
(Sections 7 and 7.6).

## What shipped

- **Output schema** (`apps/web/lib/scam/schema.ts`): Zod `OutputSchema` for the
  PRD 6.2 JSON shape (risk level, confidence, red flags with evidence,
  missing info, positive signs, what to do, limits).
- **Tool layer** (`lib/scam/tools.ts`): the five PRD tools with OpenAI-style
  definitions and implementations:
  - `check_email_domain` — free-provider detection + email/website match (pure)
  - `check_domain_age` — RDAP over HTTPS, 5 s timeout, unknown on failure
  - `check_link_safety` — Safe Browsing lookup only; the URL itself is never opened
  - `check_warning_lists` — service-role lookup on normalized company keys
  - `check_user_reports` — aggregate counts only, never other users' text
    Network/DB access is injected so tests never touch the real world.
- **Groq loop** (`lib/scam/groq.ts`): zero-dependency fetch client for the
  OpenAI-compatible endpoint, PRD 6.3 system prompt, tool-calling loop capped at
  `MAX_TOOL_ROUNDS` (3) and `MAX_TOOL_CALLS_PER_CHECK` (5), malformed tool args
  and unknown tools degrade to JSON error results, post + tool results framed
  as untrusted data.
- **Code guardrails** (`lib/scam/validate.ts`): JSON extraction, schema parse,
  banned-claim scan (`safe`, `legit`, `verified`, `scam`, …), evidence matching
  for every red flag (normalized quotes; dropped otherwise), final risk =
  max(rules, model, surviving-flag severity), confidence downgrade on dropped
  flags, limits statement always attached, rules-only fallback.
- **Pipeline + worker** (`lib/scam/process-check.ts`):
  - cache by `content_hash` (same user, done AI check < 14 days, `cached: true`,
    does not count against the cap)
  - per-user daily AI cap (`AI_DAILY_LIMIT_PER_USER`)
  - `POST /api/jobs/:id/check` and job capture insert a pending check and run
    the worker in Next `after()`; `GET /api/jobs/:id/check` serves polling
  - the worker claims rows atomically (`status=pending -> running`), retries up
    to `CHECK_MAX_RETRIES` (2), and marks `failed` with the rules-only result
    still visible; idempotent by claim, never logs post content.
- **UI**: the check panel now renders the AI red flags (with quotes), missing
  info, positive signs, and next steps; a client poller refreshes the panel when
  the background check finishes; "Re-run check" and feedback buttons
  (Helpful / Warning was wrong / Report scam) post through the existing
  `/api/reports`.
- **Migration** `0003_phase4_ai_checks.sql`: `scam_checks.cached` plus indexes
  for the daily cap, pending-check polling, and report key lookups.

## Checks

- `pnpm typecheck` / `lint` / `format` ✅
- `pnpm test` ✅ — 127 tests. New suites: `validate` (15), `tools` (16),
  `groq` (7), `process-check` (6) covering injected instructions, invented
  evidence, banned claims, retry/fallback, tool caps, and lookup failures.
- `pnpm build:web` ✅ (routes `/api/jobs/[id]/check` built).

## What cannot be verified here

- Safe Browsing lookups: need `SAFE_BROWSING_API_KEY`.
- Warning-list matching against real data: `warning_lists` is empty until
  official lists are loaded (no import tool yet; the DMW/SEC sources offer no
  documented API, so any loader must respect their terms).
- Background `after()` execution on a real serverless deployment and the
  Supabase migrations themselves: no Supabase project schema is configured in
  this environment; the SQL follows the 0001 conventions.

## Verified with a real Groq key (2026-12-21)

`GROQ_MODEL=openai/gpt-oss-120b`. A live smoke run over a scam-style post
confirmed: AI field extraction (all values present in the post), rule hits,
the tool-calling explanation, schema-valid JSON, **zero banned claims**, and
5 evidence-supported red flags after validation. gpt-oss models sometimes emit
malformed tool calls; the loop now falls through to a forced no-tools JSON
answer and the worker retries the check, so failures degrade to rules-only.

## Still open (user)

1. Fill `.env` (Supabase, `GROQ_API_KEY`, `GROQ_MODEL`, optional Safe Browsing
   key), apply migrations `0002` + `0003`.
2. Run `pnpm test:groq` to pick a model, then a real capture end-to-end.
3. Extend the eval runner with an AI mode once a key exists (manual runs for
   prompt/model changes per plan 9.2).
