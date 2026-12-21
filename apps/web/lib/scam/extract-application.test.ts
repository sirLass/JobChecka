import { describe, expect, it } from "vitest";
import { dateAppearsInText } from "./dates.ts";
import { filterApplicationFields } from "./extract-application.ts";

const EMAIL = [
  "Hi Brian,",
  "Thank you for applying to Acme BPO Solutions for the Customer Service Representative role.",
  "We received your application on March 12, 2026.",
  "Regards, Acme Talent Team",
].join("\n");

describe("dateAppearsInText", () => {
  it("accepts dates the email states (month name or numeric)", () => {
    expect(dateAppearsInText("2026-03-12", EMAIL)).toBe(true);
    expect(dateAppearsInText("2026-03-12", "submitted 3/12/2026")).toBe(true);
    expect(dateAppearsInText("2026-03-12", "submitted 12-03-2026")).toBe(true);
  });

  it("rejects dates the email does not state", () => {
    expect(dateAppearsInText("2026-04-01", EMAIL)).toBe(false);
    expect(dateAppearsInText("2025-03-12", EMAIL)).toBe(false);
    expect(dateAppearsInText("not-a-date", EMAIL)).toBe(false);
  });
});

describe("filterApplicationFields", () => {
  it("keeps title/company/date that appear in the email", () => {
    const fields = filterApplicationFields(
      {
        title: "Customer Service Representative",
        company_name: "Acme BPO Solutions",
        applied_at: "2026-03-12",
      },
      EMAIL,
    );
    expect(fields).toEqual({
      title: "Customer Service Representative",
      company_name: "Acme BPO Solutions",
      applied_at: "2026-03-12",
    });
  });

  it("drops invented values and bad dates", () => {
    const fields = filterApplicationFields(
      { title: "Senior Engineer", company_name: "Other Corp", applied_at: "2026-04-01" },
      EMAIL,
    );
    expect(fields).toEqual({});
  });

  it("handles non-object model output", () => {
    expect(filterApplicationFields(null, EMAIL)).toEqual({});
    expect(filterApplicationFields([], EMAIL)).toEqual({});
  });
});
