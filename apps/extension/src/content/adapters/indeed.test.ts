import { describe, expect, it } from "vitest";
import { indeedAdapter } from "./indeed.ts";
import { loadFixture, removeJsonLd } from "./test-utils.ts";

const URL_JOB = new URL("https://ph.indeed.com/viewjob?jk=abc123");
const URL_SEARCH = new URL("https://ph.indeed.com/jobs?q=warehouse");

describe("indeed adapter", () => {
  it("matches Indeed hosts", () => {
    expect(indeedAdapter.matches(URL_JOB)).toBe(true);
    expect(indeedAdapter.matches(new URL("https://www.jobstreet.com.ph/job/1"))).toBe(false);
  });

  it("extracts a JobPosting nested in @graph", () => {
    const doc = loadFixture("indeed-job.html", URL_JOB.toString());
    expect(indeedAdapter.isJobPage(doc)).toBe(true);

    const fields = indeedAdapter.extract(doc);
    expect(fields.source_platform).toBe("indeed");
    expect(fields.title).toBe("Warehouse Associate");
    expect(fields.company_name).toBe("Fast Logistics PH");
    expect(fields.location).toContain("Bacoor");
    expect(fields.work_type).toBe("FULL_TIME");
    expect(fields.salary_text).toContain("18,000");
    expect(fields.description).toContain("pick, pack, and scan");
    expect(fields.contact_text).toContain("jobs@fastlogistics.ph");
  });

  it("falls back to data-testid selectors without JSON-LD", () => {
    const doc = loadFixture("indeed-job.html", URL_JOB.toString());
    removeJsonLd(doc);

    const fields = indeedAdapter.extract(doc);
    expect(fields.title).toBe("Warehouse Associate");
    expect(fields.company_name).toBe("Fast Logistics PH");
    expect(fields.location).toBe("Bacoor, Cavite");
    expect(fields.description).toContain("Walk-in interviews");
  });

  it("does not treat a search page as a job page", () => {
    const doc = loadFixture("indeed-job.html", URL_SEARCH.toString());
    removeJsonLd(doc);
    doc.querySelector("#jobDescriptionText")?.remove();
    expect(indeedAdapter.isJobPage(doc)).toBe(false);
  });
});
