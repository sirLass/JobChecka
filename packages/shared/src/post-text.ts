/**
 * Heuristics for user-supplied post text (PRD 5.1 step 5):
 * - detect a paste that is only a link (ask for the post instead),
 * - split text that contains several job posts so the user can choose one.
 *
 * Conservative on purpose: a normal post with paragraphs stays one post.
 */

/** True when the text is nothing but a single http(s) URL. */
export function isLinkOnly(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return /^https?:\/\/\S+$/i.test(trimmed);
}

/** Explicit separators people use between posts. */
const EXPLICIT_SEPARATOR = /\n\s*(?:-{3,}|={3,}|\*{3,})\s*\n/;

/**
 * Lines that plausibly start a *new* job post. Kept narrow ("Hiring…" style)
 * because generic words like "Position:" often appear inside a single post.
 */
const POST_HEADER =
  /^(?:\s*(?:now\s+hiring|hiring|we(?:'| a)re hiring|job\s+(?:vacancy|opening|posting)))/gim;

/** Candidate posts in the text; `[text]` when it looks like a single post. */
export function splitLikelyPosts(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const explicit = trimmed
    .split(EXPLICIT_SEPARATOR)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (explicit.length > 1) return explicit;

  const starts = [...trimmed.matchAll(POST_HEADER)].map((match) => match.index ?? 0);
  if (starts.length < 2) return [trimmed];

  const parts: string[] = [];
  const firstStart = starts[0] ?? 0;
  if (firstStart > 0) parts.push(trimmed.slice(0, firstStart).trim());
  starts.forEach((start, index) => {
    parts.push(trimmed.slice(start, starts[index + 1] ?? trimmed.length).trim());
  });

  const cleaned = parts.filter((part) => part.length > 0);
  return cleaned.length > 1 ? cleaned : [trimmed];
}
