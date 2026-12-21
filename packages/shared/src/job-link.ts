/**
 * Job-link parsing (PRD 5.1): read the source and job id from a link's address
 * and drop tracking parameters. The link is stored as a private reference only
 * - the app never opens or fetches it.
 */

export type JobLinkSource = "jobstreet" | "indeed" | "other";

export interface ParsedJobLink {
  source: JobLinkSource;
  /** Site job id when the URL carries one. */
  jobId?: string;
  /** URL with tracking parameters and the fragment removed. */
  cleanUrl: string;
  /** Hostname, lowercase, without a leading www. */
  host: string;
}

/** Query parameters that are pure tracking noise (job ids are never matched). */
const TRACKING_PARAMS: RegExp[] = [
  /^utm_/i,
  /^fbclid$/i,
  /^gclid$/i,
  /^msclkid$/i,
  /^mc_cid$/i,
  /^mc_eid$/i,
  /^igshid$/i,
  /^ref$/i,
  /^refid$/i,
  /^referrer$/i,
  /^tracking/i,
  /^trk/i,
];

export function parseJobLink(raw: string): ParsedJobLink | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMS.some((pattern) => pattern.test(key))) url.searchParams.delete(key);
  }
  url.hash = "";

  const source: JobLinkSource =
    host === "jobstreet.com.ph" || host.endsWith(".jobstreet.com.ph")
      ? "jobstreet"
      : host === "indeed.com" || host.endsWith(".indeed.com")
        ? "indeed"
        : "other";

  let jobId: string | undefined;
  if (source === "jobstreet") {
    jobId = /\/job\/(\d+)/.exec(url.pathname)?.[1] ?? url.searchParams.get("jobId") ?? undefined;
  } else if (source === "indeed") {
    jobId =
      url.searchParams.get("vjk") ??
      url.searchParams.get("jk") ??
      /\/viewjob\/([A-Za-z0-9]+)/.exec(url.pathname)?.[1] ??
      undefined;
  }

  return { source, jobId, cleanUrl: url.toString(), host };
}
