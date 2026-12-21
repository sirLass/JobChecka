/**
 * Clean OCR output before the user reviews it (PRD 5.1 step 2: remove menus,
 * other listings and account details on the device where possible).
 *
 * Deliberately conservative: only exact menu-like lines are dropped, plus any
 * line containing the signed-in user's email. The user always sees and edits
 * the result before anything is saved.
 */

import { MAX_DESCRIPTION_LENGTH } from "@jobsafe/shared";

/** Exact (case-insensitive) single-line chrome/navigation labels. */
const MENU_LINE_RE =
  /^(?:jobs?|home|search|profile|sign in|log in|log out|menu|filters?|save|saved|apply|apply now|share|report|back|next|previous|employer|company reviews|salaries|notifications?|settings|help)$/i;

export function cleanOcrText(raw: string, userEmail?: string): string {
  const email = userEmail?.trim().toLowerCase();
  const out: string[] = [];
  for (const line of raw.replace(/\r\n?/g, "\n").split("\n")) {
    const trimmed = line.replace(/\s+/g, " ").trim();
    if (!trimmed) continue;
    if (email && trimmed.toLowerCase().includes(email)) continue;
    if (MENU_LINE_RE.test(trimmed)) continue;
    out.push(trimmed);
  }
  return out.join("\n").slice(0, MAX_DESCRIPTION_LENGTH).trim();
}
