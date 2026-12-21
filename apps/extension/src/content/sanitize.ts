/**
 * Text sanitation for captured page content (plan 6.5: "Sanitize all extracted
 * text before sending and before rendering").
 *
 * Everything here turns untrusted page HTML into plain text. The UI never uses
 * innerHTML with captured values, so script/markup can never execute; this
 * module additionally strips invisible characters and caps field sizes before
 * anything leaves the page.
 */

import { MAX_DESCRIPTION_LENGTH } from "@jobsafe/shared";

/** Remove control characters (keep \n and \t), zero-width chars, and bidi overrides. */
export function stripInvisible(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex -- stripping control characters is the point
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "")
  );
}

/** Collapse runs of whitespace while keeping paragraph breaks readable. */
export function collapseWhitespace(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Convert an HTML fragment (e.g. JSON-LD `description`) to plain text.
 * Script/style-ish elements are dropped entirely; only text survives.
 */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const node of doc.querySelectorAll(
    "script, style, noscript, iframe, object, embed, template, svg, math",
  )) {
    node.remove();
  }
  return collapseWhitespace(stripInvisible(doc.body?.textContent ?? ""));
}

/** Trim/clean a single captured field; undefined when empty after cleaning. */
export function cleanField(value: unknown, maxLength = 2000): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = collapseWhitespace(stripInvisible(value)).slice(0, maxLength).trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

/** Clean a full description, keeping the shared hard size guard. */
export function cleanDescription(value: unknown): string | undefined {
  return cleanField(value, MAX_DESCRIPTION_LENGTH);
}
