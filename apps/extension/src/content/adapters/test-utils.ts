import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

/**
 * Load a saved page fixture into a jsdom Document.
 *
 * The adapters/sanitizer use browser globals (DOMParser); vitest runs in the
 * node environment, so each fixture installs jsdom's DOMParser on globalThis.
 */
export function loadFixture(name: string, url = "https://example.com/"): Document {
  const path = new URL(`../../../fixtures/${name}`, import.meta.url);
  const html = readFileSync(path, "utf8");
  const dom = new JSDOM(html, { url });
  (globalThis as { DOMParser?: typeof DOMParser }).DOMParser = dom.window.DOMParser;
  return dom.window.document;
}

/** Remove structured data so the adapter's DOM fallback path runs. */
export function removeJsonLd(doc: Document): void {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    script.remove();
  }
}
