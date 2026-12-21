/**
 * Small DOM helpers shared by the site adapters: selector fallbacks and
 * contact-signal extraction. Everything returns undefined instead of throwing.
 */

import { extractContacts } from "@jobsafe/shared";

/** First matching element's trimmed text for a list of fallback selectors. */
export function firstText(doc: Document, selectors: string[]): string | undefined {
  for (const selector of selectors) {
    try {
      const el = doc.querySelector(selector);
      const text = el?.textContent?.trim();
      if (text) return text;
    } catch {
      // Invalid selector in a future edit must not break extraction.
    }
  }
  return undefined;
}

/** First matching element for a list of fallback selectors. */
export function firstElement(doc: Document, selectors: string[]): Element | null {
  for (const selector of selectors) {
    try {
      const el = doc.querySelector(selector);
      if (el) return el;
    } catch {
      // ignore
    }
  }
  return null;
}

/** Page <title>, with the usual "Job | Site" suffix removed. */
export function pageTitle(doc: Document): string | undefined {
  const raw = doc.title?.trim();
  if (!raw) return undefined;
  const cut = raw.split(/\s+[|\u2013-]\s+/)[0]?.trim();
  return cut || raw;
}

/**
 * One contact_text blob for the saved job: emails, phones, chat handles, and
 * links found in the captured text (Phase 2 extract-contacts reuse).
 */
export function buildContactText(...texts: (string | undefined)[]): string | undefined {
  const source = texts.filter((t): t is string => Boolean(t)).join("\n");
  if (!source) return undefined;
  const contacts = extractContacts(source);
  const lines: string[] = [];
  if (contacts.emails.length > 0) lines.push(`Emails: ${contacts.emails.join(", ")}`);
  if (contacts.phones.length > 0) lines.push(`Phones: ${contacts.phones.join(", ")}`);
  if (contacts.chatHandles.length > 0) {
    lines.push(
      `Chat: ${contacts.chatHandles.map((h) => `${h.platform} (${h.handle})`).join(", ")}`,
    );
  }
  if (contacts.urls.length > 0) lines.push(`Links: ${contacts.urls.slice(0, 10).join(", ")}`);
  return lines.length > 0 ? lines.join("\n") : undefined;
}
