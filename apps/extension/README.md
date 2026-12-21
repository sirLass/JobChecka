# JobSafe Tracker extension (Chrome MV3)

Captures job posts from JobStreet PH and Indeed PH, shows the instant rules
check, and saves everything to your JobSafe Tracker dashboard.

## Build

```sh
pnpm install
pnpm --filter @jobsafe/extension build   # writes apps/extension/dist
# or, while developing JS/TS:
pnpm --filter @jobsafe/extension dev
```

## Load it in Chrome

1. Open `chrome://extensions`, enable **Developer mode**.
2. **Load unpacked** → select `apps/extension/dist`.
3. Start the dashboard (`pnpm dev:web`) and sign in there, then open the popup
   and click **Sign in** (it hands the session from the web app to the
   extension).
4. Open a job page on JobStreet PH or Indeed PH and click **Check & Save**.

The popup's Settings section points the extension at a different server URL
(default `http://localhost:3000`).

## Layout

```
src/
  manifest.ts        typed MV3 manifest, written to dist/manifest.json at build time
  background/        service worker: session refresh, API calls, badge, storage
  content/           on-page capture button/panel + site adapters + sanitizer
    adapters/        jobstreet.ts, indeed.ts (JSON-LD first, DOM fallbacks)
  popup/             popup UI (sign-in state, recent captures, paste, settings)
  lib/               message contracts, typed storage helpers
fixtures/            saved HTML pages used by adapter unit tests
```

Tests live next to the code and run from the repo root:

```sh
pnpm test
```
