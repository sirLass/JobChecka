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
});
