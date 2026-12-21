/**
 * On-device OCR (PRD 5.1: Tesseract.js, image discarded afterwards).
 *
 * Everything is bundled in the extension: worker script, WASM core, and the
 * English traineddata. No CDN, no remote code, no network. Images stay in
 * memory only for the duration of recognition.
 */

import { createWorker } from "tesseract.js";
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_SCREENSHOTS } from "../config.ts";

export interface ImageLike {
  name?: string;
  size: number;
  type: string;
}

export interface OcrProgress {
  label: string;
  ratio: number;
}

/** Size/type/count checks with human-readable reasons (pure, unit tested). */
export function validateImages(
  images: ImageLike[],
  alreadySelected = 0,
): { accepted: ImageLike[]; errors: string[] } {
  const accepted: ImageLike[] = [];
  const errors: string[] = [];
  for (const image of images) {
    if (alreadySelected + accepted.length >= MAX_SCREENSHOTS) {
      errors.push(`At most ${MAX_SCREENSHOTS} screenshots per check.`);
      break;
    }
    if (!ACCEPTED_IMAGE_TYPES.includes(image.type)) {
      errors.push(`${image.name ?? "File"}: use PNG, JPEG, WebP, or BMP.`);
      continue;
    }
    if (image.size > MAX_IMAGE_BYTES) {
      errors.push(`${image.name ?? "File"}: larger than ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.`);
      continue;
    }
    accepted.push(image);
  }
  return { accepted, errors };
}

/**
 * OCR a batch of screenshots sequentially and return the combined text.
 * Creates and always terminates the worker (no state survives the call).
 */
export async function recognizeImages(
  files: File[],
  onProgress: (progress: OcrProgress) => void,
): Promise<string> {
  const worker = await createWorker("eng", 1, {
    workerPath: chrome.runtime.getURL("tesseract/worker.min.js"),
    corePath: chrome.runtime.getURL("tesseract/core"),
    langPath: chrome.runtime.getURL("tesseract/lang"),
    workerBlobURL: false,
    gzip: true,
    logger: (message) => {
      onProgress({
        label: message.status ?? "working",
        ratio: typeof message.progress === "number" ? message.progress : 0,
      });
    },
  });

  try {
    const parts: string[] = [];
    for (const file of files) {
      const { data } = await worker.recognize(file);
      const text = data.text.trim();
      if (text) parts.push(text);
    }
    return parts.join("\n\n");
  } finally {
    await worker.terminate();
  }
}
