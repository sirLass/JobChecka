# Phase 3 Status — Chrome Extension (PRD v0.2: side panel, no page access)

**Status: rebuilt for PRD v0.2, checks green.** Phase 3 of
`DOCUMENTATION/IMPLEMENTATION_PLAN.md` (Section 6), as amended by PRD v0.2.

## What changed and why

PRD v0.2 removes page capture from JobStreet/Indeed entirely ("by any method:
DOM reading, screenshot, fetching a link") and turns the extension into a side
panel where the user supplies the post. The first Phase 3 build (site adapters,
content script, host permissions, auto-check) was removed rather than kept as
dead or non-compliant code.

## What shipped

- **Side panel extension** (`apps/extension`): MV3 with only `storage` and
  `sidePanel` permissions, **no host permissions and no content scripts**. The
  toolbar icon opens the panel (`chrome.sidePanel.setPanelBehavior`).
- **Input flow (PRD 5.1)**: paste text; optional job link (stored only - parsed
  for source/job id, tracking parameters stripped, never opened); screenshots
  (up to 5, PNG/JPEG/WebP/BMP, 5 MB each) read by **on-device Tesseract.js OCR**
  with the worker, LSTM WASM core, and English traineddata bundled locally (no
  CDN, no remote code; `wasm-unsafe-eval` is the only CSP addition).
- **OCR cleanup**: menu-only lines and the signed-in user's email are dropped
  from OCR text before review; the user always edits the text before saving.
- **AI field extraction**: the side panel calls `POST /api/extract`; the model
  proposes title/company/location/work type/salary and the server keeps a value
  only if it appears in the input (`filterExtractedFields`). Without Groq keys
  this silently returns empty fields and manual entry continues.
- **Save + result**: `POST /api/jobs` via the background worker; the panel shows
  the rules verdict immediately and polls the check until the AI explanation is
  done. A one-minute background alarm finishes the check even after the panel
  closes, updates the toolbar badge, and (if enabled) shows a generic
  risk-upgrade notification. `notifications` is an optional permission,
  requested only from the Settings checkbox. Duplicate posts (same user +
  content hash) return the existing job instead of creating a copy.
- **Session handoff**: the web app's `/extension-auth` page passes the Supabase
  session through `externally_connectable`; the worker refreshes it near expiry
  using the public Supabase config from `GET /api/extension/config`.
- **Server**: `POST /api/extract`, contact extraction from the description
  when no contact text is supplied, duplicate detection, and the extension
  config route now returns `captureSites: []` (the remote switch for any future
  permitted site).

## Checks

- `pnpm typecheck` / `lint` / `format:check` ✅
- `pnpm test` ✅ (shared link parser, OCR text cleanup/image validation, AI
  field filtering; the removed adapter fixture tests are gone with the code)
- `pnpm build:extension` ✅ (manifest has no host permissions; OCR assets
  ~22 MB in `dist/tesseract`)
- `pnpm build:web` ✅

## Still open (user)

1. Load `apps/extension/dist` in Chrome and do the manual QA pass (real
   screenshots across phone/desktop captures, OCR accuracy on messy images).
2. Fill `.env` (Supabase, Groq) and apply migrations before the end-to-end test.
3. Add the production dashboard origin to `EXTERNALLY_CONNECTABLE_ORIGINS` and
   the side panel's server URL when deployed.
