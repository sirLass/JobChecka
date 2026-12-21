# JobSafe Tracker extension (Chrome MV3 side panel)

Paste a job post (or read screenshots with on-device OCR), run the warning-sign
check, and save everything to your private JobSafe Tracker dashboard.

**PRD v0.2:** the extension reads no page content and requests no access to job
sites. It is a side panel around the paste / screenshot / check flow. One-click
capture for specifically permitted sites is a later, separately-approved
feature (empty list today, served by `GET /api/extension/config`).

## Build

```sh
pnpm install
pnpm --filter @jobsafe/extension build   # writes apps/extension/dist
# or, while developing JS/TS:
pnpm --filter @jobsafe/extension dev
```

The build bundles Tesseract's worker, LSTM WASM core, and English traineddata
into `dist/tesseract/` (~22 MB) so OCR runs fully on-device with no CDN and no
remote code.

## Load it in Chrome

1. Open `chrome://extensions`, enable **Developer mode**.
2. **Load unpacked** → select `apps/extension/dist`.
3. Start the dashboard (`pnpm dev:web`), sign in there, then open the side panel
   (toolbar icon), click **Sign in**, and approve the handoff tab.
4. Paste a post (or add screenshots and click **Read screenshots**), review the
   text, then **Check & save**.

The Settings section at the bottom points the extension at a different server
URL (default `http://localhost:3000`).

## Layout

```
src/
  manifest.ts        typed MV3 manifest, written to dist/manifest.json at build time
  background/        service worker: session refresh, API calls, badge, storage
  sidepanel/         the UI: paste/screenshot flow, OCR, result rendering
  lib/               message contracts, typed storage helpers
```

Tests live next to the code and run from the repo root:

```sh
pnpm test
```
