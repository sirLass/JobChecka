/**
 * Copies Tesseract's worker, LSTM WASM core, and English traineddata into
 * apps/web/public/tesseract so guest-mode OCR runs fully in the browser with
 * no CDN and no remote code (PRD 5.1/5.8, same approach as the extension).
 *
 * Runs before `next dev` / `next build` (see apps/web/package.json). The output
 * is gitignored - it is a build artifact from node_modules.
 */

import { copyFile, mkdir, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const outDir = path.join(root, "public", "tesseract");

const tesseractPkg = require.resolve("tesseract.js/package.json");
const tesseractDir = path.dirname(tesseractPkg);
const coreDir = path.dirname(createRequire(tesseractPkg).resolve("tesseract.js-core"));
const langDir = path.dirname(require.resolve("@tesseract.js-data/eng"));

const coreOut = path.join(outDir, "core");
const langOut = path.join(outDir, "lang");
await mkdir(coreOut, { recursive: true });
await mkdir(langOut, { recursive: true });

await copyFile(path.join(tesseractDir, "dist/worker.min.js"), path.join(outDir, "worker.min.js"));

for (const file of await readdir(coreDir)) {
  if (/lstm/.test(file) && (file.endsWith(".wasm") || file.endsWith(".wasm.js"))) {
    await copyFile(path.join(coreDir, file), path.join(coreOut, file));
  }
}

await copyFile(
  path.join(langDir, "4.0.0_best_int/eng.traineddata.gz"),
  path.join(langOut, "eng.traineddata.gz"),
);

console.log(`[ocr] copied Tesseract assets to ${path.relative(root, outDir)}`);
