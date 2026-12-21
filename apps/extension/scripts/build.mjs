/**
 * Extension build (esbuild).
 *
 * Produces a loadable unpacked extension in apps/extension/dist:
 *   manifest.json  (generated from src/manifest.ts — single source of truth)
 *   background.js  (ESM service worker)
 *   content.js     (IIFE content script; MV3 content scripts are not modules)
 *   popup.html / popup.css / popup.js
 *
 * Usage: pnpm --filter @jobsafe/extension build   (or `dev` to watch)
 */

import { build, context } from "esbuild";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const watch = process.argv.includes("--watch");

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
    entryPoints: ["src/content/index.ts"],
    outfile: "dist/content.js",
    format: "iife",
    platform: "browser",
  },
  {
    ...common,
    entryPoints: ["src/popup/popup.ts"],
    outfile: "dist/popup.js",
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
  for (const file of ["popup.html", "popup.css"]) {
    await copyFile(path.join(root, "src/popup", file), path.join(dist, file));
  }
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await writeManifest();
await copyStatic();

if (watch) {
  for (const options of entries) {
    const ctx = await context(options);
    await ctx.watch();
  }
  console.log("[extension] watching JS/TS changes; re-run for manifest/html/css edits");
} else {
  await Promise.all(entries.map((options) => build(options)));
}
