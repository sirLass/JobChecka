# Phase 3 Status — Chrome Extension Capture

**Status: code complete, checks green.** Phase 3 of `DOCUMENTATION/IMPLEMENTATION_PLAN.md`
(Section 6).

## What shipped

- **Extension workspace** (`apps/extension`): esbuild build (`pnpm build:extension`,
  watch with `pnpm dev:extension`) producing a loadable unpacked extension in
  `apps/extension/dist`. The Manifest V3 manifest is generated from
  `src/manifest.ts` (typed, single source of truth) with minimal permissions:
  `storage`, `activeTab`, host access limited to JobStreet PH and Indeed PH.
- **Site adapters** (`src/content/adapters/`): `JobAdapter` interface, JobStreet PH
  and Indeed PH adapters. JSON-LD `schema.org/JobPosting` first (including
  `@graph` nesting), site selectors (`data-automation`, `data-testid`,
  `#jobDescriptionText`) as fallback. Extraction never throws: a changed layout
  yields partial fields. Each capture records the adapter version.
- **Sanitization** (`src/content/sanitize.ts`): HTML → plain text, script/style
  nodes dropped, control/zero-width/bidi characters stripped, whitespace
  collapsed, 20k description cap. Contact signals reuse the shared
  `extractContacts`.
- **On-page UI** (`src/content/ui.ts`): Shadow DOM button + panel (site CSS
  cannot reach in, ours cannot leak out). Every value is written with
  `textContent`; no innerHTML with captured data.
- **Background service worker**: owns the Supabase session handed over by the
  web app, refreshes it near expiry, calls the API with a Bearer token,
  remembers recent captures, caches adapter kill-switch config, and updates the
  toolbar badge from check risk levels.
- **Popup**: sign-in state, recent captures with risk badges, paste-a-post form,
  auto-check opt-in with consent text, server URL setting.
- **Web app integration**:
  - `requireUser(request)` now accepts `Authorization: Bearer <supabase token>`
    in addition to cookies (every route keeps working unchanged).
  - CORS headers for `/api/*` plus explicit `OPTIONS` handlers on the
    extension-facing routes (Bearer auth, no cookies, so `*` origin is safe).
  - `/extension-auth` page: hands the cookie session to the extension via
    `externally_connectable` messaging (`#ext=<extension id>` from the popup).
  - `GET /api/extension/config`: public adapter kill switches
    (`EXTENSION_ADAPTER_*` env) plus the public Supabase URL/anon key the
    extension needs to refresh its session.
  - Migration `0002_phase3_extension_capture.sql`: `jobs.adapter_version`.

## Checks

- `pnpm typecheck` / `lint` / `format:check` ✅
- `pnpm test` ✅ — 127 tests, including 13 extension tests (adapter fixtures for
  both sites, DOM fallback, partial extraction, sanitizer/XSS cases)
- `pnpm build:extension` ✅, `pnpm build:web` ✅
- CORS verified against `next start`: `GET /api/extension/config` and
  `OPTIONS /api/jobs` both return the allow-origin/method/header headers.

## Design notes

- Auto-check (opt-in) sends the opened job page to the server, where the rules
  run first (<1 s). The PRD also wants the rules to run locally in the extension
  before sending; the rule engine currently lives in `apps/web/lib/scam`, so
  local pre-run would mean moving it to `packages/shared` (deferred, documented
  here rather than duplicating the engine).
- The on-page trigger is the "Check & Save" button. The optional "Track this
  job?" prompt after the site's own Apply button is not intercepted (it can
  navigate away before a prompt is useful); the button covers the same flow.
- `externally_connectable` lists `http://localhost:3000/*` and a production
  placeholder origin in `src/manifest.ts`; update it with the real domain.
- No store icons yet (Chrome shows the default icon when loading unpacked);
  store assets are Phase 5 work.

## Still open (user)

1. Apply migrations `0002` (and `0003` from Phase 4) and fill `.env` (Supabase).
2. Load `apps/extension/dist` in Chrome, sign in through the popup, and run the
   manual QA checklist on real JobStreet/Indeed pages (layouts change; adapter
   versions exist for exactly this).
3. Verify exact hostnames and the production dashboard origin before store
   submission.
