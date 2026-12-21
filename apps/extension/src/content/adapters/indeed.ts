/**
 * Indeed PH adapter (ph.indeed.com viewjob pages).
 *
 * JSON-LD first, then Indeed's data-testid attributes and the classic
 * #jobDescriptionText block. Never throws; partial results are expected when
 * the site changes.
 */

import { cleanDescription, cleanField, htmlToText } from "../sanitize.ts";
import { buildContactText, firstText, pageTitle } from "./dom.ts";
import { asText, findJobPosting, jsonLdLocation, jsonLdSalary } from "./json-ld.ts";
import type { CapturedFields, JobAdapter } from "./types.ts";

const SELECTORS = {
  title: [
    '[data-testid="jobsearch-JobInfoHeader-title"]',
    'h1[data-testid="jobsearch-JobInfoHeader-title"]',
    "h1.jobsearch-JobInfoHeader-title",
    "h1",
  ],
  company: [
    '[data-testid="inlineHeader-companyName"]',
    '[data-testid="company-name"]',
    '[data-company-name="true"]',
  ],
  location: ['[data-testid="inlineHeader-companyLocation"]', '[data-testid="job-location"]'],
  salary: ["#salaryInfoAndJobType", '[data-testid="attribute_snippet_testid"]'],
  description: ["#jobDescriptionText", '[data-testid="jobDescriptionText"]'],
};

export const indeedAdapter: JobAdapter = {
  id: "indeed",
  label: "Indeed PH",
  version: "2026.12-indeed-1",

  matches(url: URL): boolean {
    return url.hostname === "ph.indeed.com" || url.hostname.endsWith(".indeed.com");
  },

  isJobPage(doc: Document): boolean {
    if (findJobPosting(doc)) return true;
    if (doc.querySelector(SELECTORS.description.join(","))) return true;
    const pathname = globalThis.location?.pathname ?? doc.location?.pathname ?? "";
    const search = globalThis.location?.search ?? doc.location?.search ?? "";
    return /\/viewjob/.test(pathname) || /[?&]vjk=/.test(search);
  },

  extract(doc: Document): Partial<CapturedFields> {
    try {
      const posting = findJobPosting(doc);
      const title =
        cleanField(asText(posting?.title) ?? asText(posting?.name)) ??
        cleanField(firstText(doc, SELECTORS.title)) ??
        cleanField(pageTitle(doc));
      const company =
        cleanField(
          asText(
            posting?.hiringOrganization && typeof posting.hiringOrganization === "object"
              ? (posting.hiringOrganization as Record<string, unknown>).name
              : posting?.hiringOrganization,
          ),
        ) ?? cleanField(firstText(doc, SELECTORS.company));
      const location =
        cleanField(jsonLdLocation(posting ?? {})) ?? cleanField(firstText(doc, SELECTORS.location));
      const workType = cleanField(asText(posting?.employmentType));
      const salary =
        cleanField(jsonLdSalary(posting ?? {})) ?? cleanField(firstText(doc, SELECTORS.salary));
      const description =
        cleanDescription(htmlToText(asText(posting?.description))) ??
        cleanDescription(firstText(doc, SELECTORS.description));

      const contact = buildContactText(title, company, description);

      const fields: Partial<CapturedFields> = {
        source_platform: "indeed",
        adapter_version: indeedAdapter.version,
      };
      if (title) fields.title = title;
      if (company) fields.company_name = company;
      if (location) fields.location = location;
      if (workType) fields.work_type = workType;
      if (salary) fields.salary_text = salary;
      if (description) fields.description = description;
      if (contact) fields.contact_text = contact;
      return fields;
    } catch {
      return { source_platform: "indeed", adapter_version: indeedAdapter.version };
    }
  },
};
