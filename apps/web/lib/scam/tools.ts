/**
 * Tool definitions and implementations for the AI explanation layer
 * (PRD 5.2 stage 2, plan 7.1/7.4).
 *
 * Every tool is code, not model judgment: small JSON results, input validation,
 * a timeout, and graceful "unknown" when data is unavailable. Network and DB
 * access are injected so unit tests never touch the real world.
 */

import { emailDomain, urlHost, type ReportKey, type WarningListEntry } from "@jobsafe/shared";
import { FREE_EMAIL_DOMAINS } from "./rules.ts";

export interface ToolDef {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ToolContext {
  fetch: typeof fetch;
  now?: () => Date;
  /** Override for tests; defaults to process.env.SAFE_BROWSING_API_KEY. */
  safeBrowsingKey?: string;
  /** Service-role DB lookup of loaded official lists (normalized key match). */
  warningListLookup?: (entryKey: string) => Promise<WarningListEntry[]>;
  /** Service-role aggregate of community reports (counts only, never text). */
  userReportCounts?: (keys: ReportKey) => Promise<{ count: number; latest?: string }>;
}

export type ToolImpl = (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
export type ToolImpls = Record<string, ToolImpl>;

/** OpenAI-style function definitions sent to Groq. */
export const toolDefs: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "check_email_domain",
      description:
        "Compare an email's domain with the company website domain and detect free email providers.",
      parameters: {
        type: "object",
        properties: {
          email: { type: "string", description: "The contact email from the post." },
          website: { type: "string", description: "Company website, if the post names one." },
        },
        required: ["email"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_domain_age",
      description: "Get the registration date and age in days of a website domain (RDAP lookup).",
      parameters: {
        type: "object",
        properties: { domain: { type: "string", description: "Bare domain, e.g. acme.com.ph" } },
        required: ["domain"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_link_safety",
      description: "Check a URL against a safe-browsing lookup without opening it.",
      parameters: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_warning_lists",
      description:
        "Check if a company name appears on loaded official warning or licensed-agency lists.",
      parameters: {
        type: "object",
        properties: { company_name: { type: "string" } },
        required: ["company_name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_user_reports",
      description: "Count how many users reported posts with the same company, domain, or contact.",
      parameters: {
        type: "object",
        properties: {
          company_name: { type: "string" },
          domain: { type: "string" },
          contact: { type: "string" },
        },
      },
    },
  },
];

function str(args: Record<string, unknown>, key: string, max = 500): string | undefined {
  const value = args[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

/**
 * Stable key for company matching against warning lists and reports:
 * lowercase, punctuation removed, corporate suffixes dropped.
 */
export function normalizeCompanyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(
      /\b(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|philippines|ph|phils)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;

export function createToolImpls(ctx: ToolContext): ToolImpls {
  const fetchImpl = ctx.fetch;
  const now = ctx.now ?? (() => new Date());

  return {
    async check_email_domain(args) {
      const email = str(args, "email", 254);
      if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return { error: "invalid_email" };
      }
      const domain = emailDomain(email);
      const free = FREE_EMAIL_DOMAINS.has(domain);
      const website = str(args, "website", 2000);
      const websiteDomain = website ? urlHost(website) || undefined : undefined;
      let match: "match" | "mismatch" | "no_website" = "no_website";
      if (websiteDomain && !free) {
        match =
          domain === websiteDomain ||
          domain.endsWith(`.${websiteDomain}`) ||
          websiteDomain.endsWith(`.${domain}`)
            ? "match"
            : "mismatch";
      }
      return {
        email_domain: domain,
        free_provider: free,
        website_domain: websiteDomain ?? null,
        match,
      };
    },

    async check_domain_age(args) {
      const raw = str(args, "domain", 253)?.replace(/^https?:\/\//i, "");
      const domain = (raw?.split("/")[0] ?? "").replace(/^www\./i, "").toLowerCase();
      if (!domain || !DOMAIN_RE.test(domain)) return { error: "invalid_domain" };

      try {
        const res = await fetchImpl(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) return { domain, status: "unknown", reason: `http_${res.status}` };
        const data = (await res.json()) as {
          events?: { eventAction?: string; eventDate?: string }[];
        };
        const registration = data.events?.find(
          (event) => (event.eventAction ?? "").toLowerCase() === "registration",
        );
        if (!registration?.eventDate) {
          return { domain, status: "unknown", reason: "no_registration_event" };
        }
        const registered = new Date(registration.eventDate);
        if (Number.isNaN(registered.getTime())) return { domain, status: "unknown" };
        const ageDays = Math.max(
          0,
          Math.floor((now().getTime() - registered.getTime()) / 86_400_000),
        );
        return {
          domain,
          registered_at: registered.toISOString(),
          age_days: ageDays,
          very_new: ageDays < 90,
        };
      } catch {
        return { domain, status: "unknown", reason: "lookup_failed" };
      }
    },

    async check_link_safety(args) {
      const raw = str(args, "url", 2000);
      if (!raw) return { error: "invalid_url" };
      let parsed: URL;
      try {
        parsed = new URL(raw);
      } catch {
        return { error: "invalid_url" };
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return { error: "invalid_url" };
      }

      const key = ctx.safeBrowsingKey ?? process.env.SAFE_BROWSING_API_KEY;
      if (!key) return { url: parsed.href, status: "unknown", reason: "lookup_not_configured" };

      try {
        // Lookup only: the URL itself is never fetched.
        const res = await fetchImpl(
          `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(5000),
            body: JSON.stringify({
              client: { clientId: "jobsafe-tracker", clientVersion: "0.1.0" },
              threatInfo: {
                threatTypes: [
                  "MALWARE",
                  "SOCIAL_ENGINEERING",
                  "UNWANTED_SOFTWARE",
                  "POTENTIALLY_HARMFUL_APPLICATION",
                ],
                platformTypes: ["ANY_PLATFORM"],
                threatEntryTypes: ["URL"],
                threatEntries: [{ url: parsed.href }],
              },
            }),
          },
        );
        if (!res.ok) return { url: parsed.href, status: "unknown", reason: `http_${res.status}` };
        const data = (await res.json()) as { matches?: { threatType?: string }[] };
        const threats = (data.matches ?? [])
          .map((match) => match.threatType)
          .filter((type): type is string => Boolean(type));
        return threats.length > 0
          ? { url: parsed.href, status: "suspicious", threats }
          : { url: parsed.href, status: "no_match" };
      } catch {
        return { url: parsed.href, status: "unknown", reason: "lookup_failed" };
      }
    },

    async check_warning_lists(args) {
      const company = str(args, "company_name", 200);
      if (!company) return { error: "invalid_company_name" };
      const key = normalizeCompanyKey(company);
      if (!key) return { error: "invalid_company_name" };
      if (!ctx.warningListLookup) return { status: "unavailable", company_key: key };
      try {
        const entries = await ctx.warningListLookup(key);
        return entries.length > 0
          ? {
              status: "match",
              company_key: key,
              matches: entries.slice(0, 5).map((entry) => ({
                list_name: entry.list_name,
                source_url: entry.source_url,
                entry: entry.entry_raw,
              })),
            }
          : { status: "no_match", company_key: key };
      } catch {
        return { status: "unavailable", company_key: key };
      }
    },

    async check_user_reports(args) {
      const company = str(args, "company_name", 200);
      const domain = str(args, "domain", 253);
      const contact = str(args, "contact", 200);
      if (!company && !domain && !contact) return { error: "no_keys" };
      if (!ctx.userReportCounts) return { status: "unavailable" };
      try {
        const { count, latest } = await ctx.userReportCounts({
          company_key: company ? normalizeCompanyKey(company) : undefined,
          domain_key: domain?.toLowerCase(),
          contact_key: contact?.toLowerCase(),
        });
        return { report_count: count, latest_date: latest ?? null };
      } catch {
        return { status: "unavailable" };
      }
    },
  };
}
