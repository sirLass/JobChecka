import { describe, expect, it } from "vitest";
import { filterExtractedFields, MAX_EXTRACTED_FIELD_LENGTH } from "./extract.ts";

const INPUT = [
  "Customer Service Representative",
  "Acme BPO Solutions",
  "Quezon City · Full-time",
  "PHP 25,000 monthly",
  "We are hiring!",
].join("\n");

describe("filterExtractedFields", () => {
  it("keeps values that appear in the input", () => {
    const fields = filterExtractedFields(
      {
        title: "Customer Service Representative",
        company_name: "Acme BPO Solutions",
        location: "Quezon City",
        work_type: "Full-time",
        salary_text: "PHP 25,000 monthly",
      },
      INPUT,
    );
    expect(fields).toEqual({
      title: "Customer Service Representative",
      company_name: "Acme BPO Solutions",
      location: "Quezon City",
      work_type: "Full-time",
      salary_text: "PHP 25,000 monthly",
    });
  });

  it("matches case- and whitespace-insensitively but keeps the model's text", () => {
    const fields = filterExtractedFields({ company_name: "acme   bpo solutions" }, INPUT);
    expect(fields.company_name).toBe("acme bpo solutions");
  });

  it("drops invented values, non-strings, and overlong values", () => {
    const fields = filterExtractedFields(
      {
        title: "Senior Wizard",
        company_name: 42,
        location: "x".repeat(MAX_EXTRACTED_FIELD_LENGTH + 1),
      },
      INPUT,
    );
    expect(fields).toEqual({});
  });

  it("handles non-object model output", () => {
    expect(filterExtractedFields(null, INPUT)).toEqual({});
    expect(filterExtractedFields([], INPUT)).toEqual({});
    expect(filterExtractedFields("title", INPUT)).toEqual({});
  });

  it("keeps explicit dates only when the post states them", () => {
    const input = "Posted March 12, 2026. Apply before April 1, 2026.";
    const fields = filterExtractedFields(
      { posted_at: "2026-03-12", expires_at: "2026-04-01" },
      input,
      new Date("2026-12-21T00:00:00Z"),
    );
    expect(fields.posted_at).toBe("2026-03-12");
    expect(fields.expires_at).toBe("2026-04-01");
    expect(fields.posted_at_approximate).toBeUndefined();
  });

  it("converts a relative posting date and marks it approximate", () => {
    const fields = filterExtractedFields(
      { posted_at: "2026-01-01" },
      "Posted 5d ago. Send your resume to hr@acme.ph.",
      new Date("2026-12-21T00:00:00Z"),
    );
    expect(fields.posted_at).toBe("2026-12-16");
    expect(fields.posted_at_approximate).toBe(true);
  });

  it("never guesses an expiration date", () => {
    const fields = filterExtractedFields(
      { expires_at: "2026-12-31" },
      "No deadline given. Apply anytime.",
      new Date("2026-12-21T00:00:00Z"),
    );
    expect(fields.expires_at).toBeUndefined();
  });
});
