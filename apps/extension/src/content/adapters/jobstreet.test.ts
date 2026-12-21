import { describe, expect, it } from "vitest";
import { jobstreetAdapter } from "./jobstreet.ts";
import { loadFixture, removeJsonLd } from "./test-utils.ts";

const URL_JOB = new URL("https://www.jobstreet.com.ph/job/72000000");
const URL_SEARCH = new URL("https://www.jobstreet.com.ph/customer-service-jobs");

describe("jobstreet adapter", () => {
  it("matches only JobStreet PH hosts", () => {
    expect(jobstreetAdapter.matches(URL_JOB)).toBe(true);
    expect(jobstreetAdapter.matches(new URL("https://ph.indeed.com/viewjob?jk=1"))).toBe(false);
  });

  it("detects a job page and extracts JSON-LD fields", () => {
    const doc = loadFixture("jobstreet-job.html", URL_JOB.toString());
    expect(jobstreetAdapter.isJobPage(doc)).toBe(true);

    const fields = jobstreetAdapter.extract(doc);
    expect(fields.source_platform).toBe("jobstreet");
    expect(fields.title).toBe("Customer Service Representative");
    expect(fields.company_name).toBe("Acme BPO Solutions Inc.");
    expect(fields.location).toContain("Quezon City");
    expect(fields.work_type).toContain("FULL_TIME");
    expect(fields.salary_text).toContain("PHP");
    expect(fields.description).toContain("customer inquiries");
    // Script content never survives sanitization.
    expect(fields.description).not.toContain("alert");
    // Contact signals come from the post text.
    expect(fields.contact_text).toContain("hr@acme-bpo.com.ph");
    expect(fields.contact_text).toContain("09175550100");
    expect(fields.adapter_version).toMatch(/jobstreet/);
  });

  it("falls back to data-automation selectors when JSON-LD is missing", () => {
    const doc = loadFixture("jobstreet-job.html", URL_JOB.toString());
    removeJsonLd(doc);

    const fields = jobstreetAdapter.extract(doc);
    expect(fields.title).toBe("Customer Service Representative");
    expect(fields.company_name).toBe("Acme BPO Solutions Inc.");
    expect(fields.location).toBe("Quezon City");
    expect(fields.salary_text).toBe("PHP 22,000 - 30,000 monthly");
    expect(fields.description).toContain("Send your resume");
  });

  it("returns partial fields instead of throwing on an empty page", () => {
    const doc = loadFixture("jobstreet-job.html", URL_JOB.toString());
    removeJsonLd(doc);
    for (const el of doc.querySelectorAll("[data-automation]")) el.remove();
    doc.querySelector("h1")?.remove();
    doc.title = "";

    const fields = jobstreetAdapter.extract(doc);
    expect(fields.source_platform).toBe("jobstreet");
    expect(fields.description).toBeUndefined();
    expect(fields.title).toBeUndefined();
  });

  it("does not treat a search page as a job page", () => {
    const doc = loadFixture("jobstreet-job.html", URL_SEARCH.toString());
    removeJsonLd(doc);
    for (const el of doc.querySelectorAll("[data-automation]")) el.remove();
    expect(jobstreetAdapter.isJobPage(doc)).toBe(false);
  });
});
