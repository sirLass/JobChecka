/**
 * JobStreet PH adapter (jobstreet.com.ph job detail pages).
 *
 * Prefers schema.org JobPosting JSON-LD; falls back to the site's
 * data-automation attributes. Version is reported with every capture so a
 * layout change is traceable. Never throws: a broken page yields partial data
 * and the user gets the editable form.
 */

import { cleanDescription, cleanField, htmlToText } from "../sanitize.ts";
import { buildContactText, firstText, pageTitle } from "./dom.ts";
import { asText, findJobPosting, jsonLdLocation, jsonLdSalary } from "./json-ld.ts";
import type { CapturedFields, JobAdapter } from "./types.ts";

const SELECTORS = {
  title: ['h1[data-automation="job-detail-title"]', '[data-automation="job-detail-title"]', "h1"],
  company: [
    '[data-automation="advertiser-name"]',
    '[data-automation="job-company-name"]',
    '[data-automation="company-name"]',
  ],
  location: ['[data-automation="job-detail-location"]', '[data-automation="job-location"]'],
  workType: ['[data-automation="job-detail-work-type"]', '[data-automation="job-work-type"]'],
  salary: ['[data-automation="job-detail-salary"]', '[data-automation="job-salary"]'],
  description: [
    '[data-automation="jobAdDetails"]',
    '[data-automation="job-detail-description"]',
    '[data-automation="jobDescription"]',
  ],
};

export const jobstreetAdapter: JobAdapter = {
  id: "jobstreet",
  label: "JobStreet PH",
  version: "2026.12-jobstreet-1",

  matches(url: URL): boolean {
    return url.hostname === "jobstreet.com.ph" || url.hostname.endsWith(".jobstreet.com.ph");
  },

  isJobPage(doc: Document): boolean {
    if (findJobPosting(doc)) return true;
    if (doc.querySelector(SELECTORS.description.join(","))) return true;
    // Detail URLs carry /job/; listing/search pages never do.
    return /\/job\//.test(globalThis.location?.pathname ?? doc.location?.pathname ?? "");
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
      const workType =
        cleanField(asText(posting?.employmentType)) ??
        cleanField(firstText(doc, SELECTORS.workType));
      const salary =
        cleanField(jsonLdSalary(posting ?? {})) ?? cleanField(firstText(doc, SELECTORS.salary));
      const description =
        cleanDescription(htmlToText(asText(posting?.description))) ??
        cleanDescription(firstText(doc, SELECTORS.description));

      const contact = buildContactText(title, company, description);

      const fields: Partial<CapturedFields> = {
        source_platform: "jobstreet",
        adapter_version: jobstreetAdapter.version,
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
      return { source_platform: "jobstreet", adapter_version: jobstreetAdapter.version };
    }
  },
};
