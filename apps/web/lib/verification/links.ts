/**
 * Verification-link generator (plan section 4, Phase 2; PRD 5.4). Presents deep
 * links to OFFICIAL sources and plain search queries so the user can verify the
 * poster themselves — no scraping, no automated lookups
 * (verification-sources.md section 4).
 *
 * All government URLs are the ones confirmed in Phase 0
 * (DOCUMENTATION/verification-sources.md). Government pages reorganize often;
 * re-verify when wiring this into real UI.
 */

import { extractContacts, urlHost } from "@jobsafe/shared";

export interface VerificationLink {
  /** Short button label shown in the check panel. */
  label: string;
  url: string;
  /** One line on what this source can (and cannot) verify. */
  description: string;
}

export interface VerificationInput {
  companyName?: string;
  sourceUrl?: string;
  description?: string;
  sourcePlatform?: string;
}

const SEC_CHECK = "https://checkwithsec.sec.gov.ph/";
const DMW_LICENSED = "https://dmw.gov.ph/inquiry/licensed-recruitment-agencies";
const DMW_ADVISORIES = "https://dmw.gov.ph/resources/issuances/advisories";
const DOLE = "https://dole.gov.ph";
const JOBSTREET_SAFETY = "https://www.jobstreet.com.ph/safe-job-searching/";

/** Abroad/agency-style postings belong to DMW territory (plan section 2). */
const ABROAD_RE =
  /\b(?:overseas|abroad|ofw|japan|korea|taiwan|canada|middle\s+east|saudi|uae|qatar|hong\s+kong|kuwait|dubai|europe|germany|australia|new\s+zealand|israel|agency|manpower|placement|deployment|poea|dmw)\b/i;

/** Hosts that are platforms/channels, never "the company website". */
const NON_COMPANY_HOSTS = new Set([
  "jobstreet.com",
  "jobstreet.com.ph",
  "indeed.com",
  "facebook.com",
  "fb.com",
  "linkedin.com",
  "instagram.com",
  "tiktok.com",
  "youtube.com",
  "google.com",
  "t.me",
  "wa.me",
  "viber.com",
  "messenger.com",
  "bit.ly",
  "tinyurl.com",
]);

const MAX_LINKS = 5;

/** First plausible company domain mentioned in the post text. */
export function companyDomainFromText(text: string): string | undefined {
  for (const url of extractContacts(text).urls) {
    const host = urlHost(url);
    if (!host || NON_COMPANY_HOSTS.has(host)) continue;
    if (host.endsWith(".jobstreet.com.ph") || host.endsWith(".indeed.com")) continue;
    return host;
  }
  return undefined;
}

function searchUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

/**
 * Build up to `MAX_LINKS` verification links, most relevant first:
 * SEC for a named company, DMW for abroad-style posts, scam/review searches,
 * a domain registration lookup, the platform's safety guide, then fallbacks.
 */
export function buildVerificationLinks(input: VerificationInput): VerificationLink[] {
  const links: VerificationLink[] = [];
  const companyName = (input.companyName ?? "").trim();
  const description = input.description ?? "";

  function push(link: VerificationLink): void {
    if (!links.some((existing) => existing.url === link.url)) links.push(link);
  }

  if (companyName) {
    push({
      label: "SEC check: company name",
      url: SEC_CHECK,
      description:
        "Search the company on the official SEC checker. Finding it does not mean the offer is real — many posts reuse registered names.",
    });
  }

  const abroadish = ABROAD_RE.test(`${companyName} ${description}`);
  if (abroadish) {
    push({
      label: "DMW list: licensed agencies",
      url: DMW_LICENSED,
      description:
        "Only agencies on the official DMW licensed list may deploy Filipino workers abroad. Never pay processing fees before you verify the license.",
    });
    push({
      label: "DMW advisories: named warnings",
      url: DMW_ADVISORIES,
      description:
        "DMW publishes numbered advisories and illegal-recruiter warnings. Check whether the names in this post appear there.",
    });
  }

  if (companyName) {
    push({
      label: `Search: ${companyName} scam reports`,
      url: searchUrl(`"${companyName}" scam`),
      description:
        "Community warnings and news coverage. Unverified by us - read the sources, not just the headlines.",
    });
    push({
      label: `Search: ${companyName} reviews`,
      url: searchUrl(`"${companyName}" reviews`),
      description:
        "Employee and applicant reviews. No results proves nothing either way; consistent complaints matter.",
    });
  }

  const domain = companyDomainFromText(description);
  if (domain) {
    push({
      label: `Domain lookup: ${domain}`,
      url: `https://rdap.org/domain/${encodeURIComponent(domain)}`,
      description:
        "Public registration data (registration date, registrar). A very new domain used by a recruiter is a warning sign.",
    });
  }

  const platform = (input.sourcePlatform ?? "").toLowerCase();
  const host = input.sourceUrl ? urlHost(input.sourceUrl) : "";
  if (platform === "jobstreet" || host.includes("jobstreet")) {
    push({
      label: "JobStreet: safe job searching",
      url: JOBSTREET_SAFETY,
      description:
        "The platform's own safety guidance - useful even for manual checks of postings you found elsewhere.",
    });
  }

  if (links.length < 2) {
    // Broad fallback so every check panel offers a non-SEC resource.
    push({
      label: "JobStreet: safe job searching",
      url: JOBSTREET_SAFETY,
      description:
        "Independent safety guidance worth reading even when this post came from elsewhere.",
    });
  }
  if (links.length < 2) {
    // Nearly empty panel (no company, plain text): add the government news page.
    push({
      label: "DOLE news & warnings",
      url: DOLE,
      description:
        "DOLE publishes recruitment scam warnings; no complete bad-employer list exists.",
    });
  }

  return links.slice(0, MAX_LINKS);
}
