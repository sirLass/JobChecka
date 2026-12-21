/**
 * Extension build (esbuild).
 *
 * Produces a loadable unpacked extension in apps/extension/dist:
 *   manifest.json        (generated from src/manifest.ts - single source of truth)
 *   background.js        (ESM service worker)
 *   sidepanel.html/css/js (the side panel UI)
 *   tesseract/           worker, LSTM WASM core, and English traineddata (local OCR)
 *
 * Usage: pnpm --filter @jobsafe/extension build   (or `dev` to watch)
 */

import { build, context } from "esbuild";
import { copyFile, cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const watch = process.argv.includes("--watch");
const require = createRequire(import.meta.url);

const common = {
  bundle: true,
  sourcemap: true,
  logLevel: "info",
  target: "chrome116",
  absWorkingDir: root,
};

const entries = [
  {
    ...common,
    entryPoints: ["src/background/service-worker.ts"],
    outfile: "dist/background.js",
    format: "esm",
    platform: "browser",
  },
  {
    ...common,
    entryPoints: ["src/sidepanel/sidepanel.ts"],
    outfile: "dist/sidepanel.js",
    format: "esm",
    platform: "browser",
  },
];

async function writeManifest() {
  const tmp = path.join(dist, ".manifest.mjs");
  await build({
    ...common,
    entryPoints: ["src/manifest.ts"],
    outfile: tmp,
    format: "esm",
    platform: "node",
    sourcemap: false,
  });
  const { manifest } = await import(`${pathToFileURL(tmp).href}?t=${Date.now()}`);
  await writeFile(path.join(dist, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await rm(tmp, { force: true });
}

async function copyStatic() {
  for (const file of ["sidepanel.html", "sidepanel.css"]) {
    await copyFile(path.join(root, "src/sidepanel", file), path.join(dist, file));
  }
  // Icons and any other static assets.
  await cp(path.join(root, "static"), dist, { recursive: true });
}

/**
 * Local OCR assets: the Tesseract worker, the LSTM-only WASM core variants
 * (feature detection picks one at runtime), and the English traineddata.
 * Everything is served from the extension itself - no CDN at runtime.
 */
async function copyOcrAssets() {
  const tesseractPkg = require.resolve("tesseract.js/package.json");
  const tesseractDir = path.dirname(tesseractPkg);
  const coreDir = path.dirname(createRequire(tesseractPkg).resolve("tesseract.js-core"));
  const engDir = path.dirname(require.resolve("@tesseract.js-data/eng"));

  const ocrDir = path.join(dist, "tesseract");
  const coreOut = path.join(ocrDir, "core");
  const langOut = path.join(ocrDir, "lang");
  await mkdir(coreOut, { recursive: true });
  await mkdir(langOut, { recursive: true });

  await copyFile(path.join(tesseractDir, "dist/worker.min.js"), path.join(ocrDir, "worker.min.js"));

  for (const file of await readdir(coreDir)) {
    if (/lstm/.test(file) && (file.endsWith(".wasm") || file.endsWith(".wasm.js"))) {
      await copyFile(path.join(coreDir, file), path.join(coreOut, file));
    }
  }

  // LSTM-only ("best_int") English data; gzip:true in the OCR client.
  await copyFile(
    path.join(engDir, "4.0.0_best_int/eng.traineddata.gz"),
    path.join(langOut, "eng.traineddata.gz"),
  );
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await writeManifest();
await copyStatic();
await copyOcrAssets();

if (watch) {
  for (const options of entries) {
    const ctx = await context(options);
    await ctx.watch();
  }
  console.log("[extension] watching JS/TS changes; re-run for manifest/html/css/OCR edits");
} else {
  await Promise.all(entries.map((options) => build(options)));
}
