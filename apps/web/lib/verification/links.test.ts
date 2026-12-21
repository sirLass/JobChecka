import { describe, expect, it } from "vitest";
import { buildVerificationLinks, companyDomainFromText } from "./links";

describe("buildVerificationLinks", () => {
  it("named company adds the SEC checker and scam/review searches", () => {
    const links = buildVerificationLinks({
      companyName: "VisibleWord Business Solutions Inc.",
      description: "Customer experience representatives, office in Mandaluyong.",
      sourcePlatform: "manual",
    });
    expect(links.map((l) => l.label)).toEqual([
      "SEC check: company name",
      "Search: VisibleWord Business Solutions Inc. scam reports",
      "Search: VisibleWord Business Solutions Inc. reviews",
    ]);
    expect(links[0]?.url).toEqual("https://checkwithsec.sec.gov.ph/");
    expect(links[1]?.url).toContain("google.com/search");
  });

  it("abroad/agency postings get DMW lists plus advisories", () => {
    const links = buildVerificationLinks({
      companyName: "North Star Overseas Solutions",
      description: "Certified sponsor can process you for Canada farm work.",
      sourcePlatform: "manual",
    });
    const labels = links.map((l) => l.label);
    expect(labels).toContain("DMW list: licensed agencies");
    expect(labels).toContain("DMW advisories: named warnings");
    expect(labels[0]).toEqual("SEC check: company name");
    expect(links).toHaveLength(5); // SEC + DMW x2 + searches x2
  });

  it("adds a domain lookup when the post names a company website", () => {
    const links = buildVerificationLinks({
      description: "Visit acme-jobs.ph for the full job description.",
    });
    const domainLink = links.find((l) => l.label === "Domain lookup: acme-jobs.ph");
    expect(domainLink?.url).toBe("https://rdap.org/domain/acme-jobs.ph");
  });

  it("ignores job-board and chat hosts for the domain lookup", () => {
    expect(companyDomainFromText("Apply via https://ph.indeed.com/viewjob or t.me/hiring")).toBe(
      undefined,
    );
    expect(companyDomainFromText("Our site: https://careers.acme.com.ph")).toBe(
      "careers.acme.com.ph",
    );
  });

  it("DOLE only fills a nearly-empty panel", () => {
    const bare = buildVerificationLinks({ description: "Some vague text with no company." });
    expect(bare.map((l) => l.label)).toEqual([
      "JobStreet: safe job searching",
      "DOLE news & warnings",
    ]);

    const withCompany = buildVerificationLinks({
      companyName: "Local BPO Inc.",
      description: "Call center agents for common accounts.",
    });
    expect(withCompany.map((l) => l.label)).not.toContain("DOLE news & warnings");
    expect(withCompany.map((l) => l.label)).toContain("SEC check: company name");
  });

  it("JobStreet captures put the platform guide in place", () => {
    const fromPlatform = buildVerificationLinks({
      sourcePlatform: "jobstreet",
      description: "Hiring delivery riders.",
    });
    expect(fromPlatform[0]?.url).toEqual("https://www.jobstreet.com.ph/safe-job-searching/");

    const fromUrl = buildVerificationLinks({
      sourceUrl: "https://www.jobstreet.com.ph/en/job/1234",
      description: "Hiring riders.",
    });
    expect(fromUrl.map((l) => l.label)).toContain("JobStreet: safe job searching");
    // Never two identical links.
    const urls = fromUrl.map((l) => l.url);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("caps total links at five", () => {
    const links = buildVerificationLinks({
      companyName: "Kitamura Manpower Solutions",
      description:
        "Licensed agency (POEA-045-LB-2023) filing for production operators in Japan. See kitamura-jobs.ph.",
      sourcePlatform: "jobstreet",
    });
    expect(links).toHaveLength(5);
  });

  it("never suggests scraping or automated lookups in copy", () => {
    const links = buildVerificationLinks({
      companyName: "Anything Inc.",
      description: "Any text.",
    });
    for (const link of links) {
      expect(link.description.toLowerCase()).not.toContain("we will verify for you");
    }
  });
});
