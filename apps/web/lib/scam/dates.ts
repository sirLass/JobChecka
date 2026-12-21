/**
 * Date helpers for job posts (PRD 5.1 "Saved fields"):
 * - an explicit date is accepted only when it actually appears in the input
 * - a relative phrase ("5d ago") is converted with the paste date and marked
 *   approximate
 * - an expiration date is never guessed
 */

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD that is also a real calendar date. */
export function isValidDateOnly(value: string): boolean {
  if (!DATE_ONLY_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * True when the text plausibly states this date: the year plus a month name,
 * a numeric day/month pair, or the exact ISO string.
 */
export function dateAppearsInText(date: string, text: string): boolean {
  if (!isValidDateOnly(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  const year = String(parsed.getUTCFullYear());
  const month = parsed.getUTCMonth() + 1;
  const day = parsed.getUTCDate();
  const monthName = new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" })
    .format(parsed)
    .toLowerCase();
  const haystack = text.toLowerCase();
  if (!haystack.includes(year)) return false;

  // "March 12", "12 March", "March 12th" - the day must be next to the month.
  const monthDay = new RegExp(`\\b${monthName}\\s+0?${day}(?:st|nd|rd|th)?\\b`, "i");
  const dayMonth = new RegExp(`\\b0?${day}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${monthName}\\b`, "i");

  return (
    monthDay.test(haystack) ||
    dayMonth.test(haystack) ||
    new RegExp(`\\b0?${month}[/\\-. ]0?${day}\\b`).test(haystack) ||
    new RegExp(`\\b0?${day}[/\\-. ]0?${month}\\b`).test(haystack) ||
    haystack.includes(date)
  );
}

const RELATIVE_PATTERNS: { re: RegExp; days: (match: RegExpMatchArray) => number }[] = [
  { re: /\b(\d{1,2})\s*(?:d|days?|araw)\s+ago\b/i, days: (m) => Number(m[1]) },
  { re: /\b(\d{1,2})\s*(?:w|weeks?|linggo)\s+ago\b/i, days: (m) => Number(m[1]) * 7 },
  { re: /\b(\d{1,2})\s*(?:months?|buwan)\s+ago\b/i, days: (m) => Number(m[1]) * 30 },
  { re: /\byesterday\b/i, days: () => 1 },
  { re: /\btoday\b/i, days: () => 0 },
];

/** Convert "5d ago"-style text using `now`; null when nothing matches. */
export function parseRelativeDate(text: string, now: Date): string | null {
  for (const { re, days } of RELATIVE_PATTERNS) {
    const match = re.exec(text);
    if (match) {
      return toDateOnly(new Date(now.getTime() - days(match) * 86_400_000));
    }
  }
  return null;
}

/** True only for a known expiration date in the past. */
export function isExpired(expiresAt: string | null | undefined, now = new Date()): boolean {
  return Boolean(expiresAt && isValidDateOnly(expiresAt) && expiresAt < toDateOnly(now));
}
