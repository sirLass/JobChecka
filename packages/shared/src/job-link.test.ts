import { describe, expect, it } from "vitest";
import { parseJobLink } from "./job-link.ts";

describe("parseJobLink", () => {
  it("recognizes JobStreet links, keeps the job id, drops tracking", () => {
    const parsed = parseJobLink(
      "https://www.jobstreet.com.ph/en/job/72000000?utm_source=newsletter&ref=abc#apply",
    );
    expect(parsed?.source).toBe("jobstreet");
    expect(parsed?.jobId).toBe("72000000");
    expect(parsed?.cleanUrl).not.toContain("utm_source");
    expect(parsed?.cleanUrl).not.toContain("#apply");
  });

  it("recognizes Indeed links and keeps vjk/jk", () => {
    const parsed = parseJobLink("https://ph.indeed.com/viewjob?vjk=abc123&utm_medium=email");
    expect(parsed?.source).toBe("indeed");
    expect(parsed?.jobId).toBe("abc123");
    expect(parsed?.cleanUrl).toContain("vjk=abc123");
    expect(parsed?.cleanUrl).not.toContain("utm_medium");

    const jk = parseJobLink("https://ph.indeed.com/viewjob?jk=def456");
    expect(jk?.jobId).toBe("def456");
  });

  it("labels other hosts as other and adds https when missing", () => {
    const parsed = parseJobLink("acme.com/careers/123");
    expect(parsed?.source).toBe("other");
    expect(parsed?.host).toBe("acme.com");
    expect(parsed?.cleanUrl.startsWith("https://acme.com")).toBe(true);
  });

  it("rejects empty and non-http input", () => {
    expect(parseJobLink("   ")).toBeNull();
    expect(parseJobLink("javascript:alert(1)")).toBeNull();
  });
});
