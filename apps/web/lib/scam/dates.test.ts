import { describe, expect, it } from "vitest";
import {
  dateAppearsInText,
  isExpired,
  isValidDateOnly,
  parseRelativeDate,
  toDateOnly,
} from "./dates.ts";

describe("isValidDateOnly", () => {
  it("accepts real calendar dates only", () => {
    expect(isValidDateOnly("2026-03-12")).toBe(true);
    expect(isValidDateOnly("2026-02-30")).toBe(false);
    expect(isValidDateOnly("2026-3-12")).toBe(false);
    expect(isValidDateOnly("not-a-date")).toBe(false);
  });
});

describe("toDateOnly", () => {
  it("formats in UTC", () => {
    expect(toDateOnly(new Date("2026-03-12T23:30:00Z"))).toBe("2026-03-12");
  });
});

describe("dateAppearsInText", () => {
  it("matches ISO, month-name, and numeric forms", () => {
    const text = "Posted March 12, 2026 · closes 2026-04-01";
    expect(dateAppearsInText("2026-03-12", text)).toBe(true);
    expect(dateAppearsInText("2026-04-01", text)).toBe(true);
    expect(dateAppearsInText("2026-03-13", text)).toBe(false);
    expect(dateAppearsInText("2025-03-12", text)).toBe(false);
  });

  it("matches day/month order too", () => {
    expect(dateAppearsInText("2026-03-12", "posted 12/03/2026")).toBe(true);
  });
});

describe("parseRelativeDate", () => {
  const now = new Date("2026-12-21T10:00:00Z");

  it("converts days, weeks, months, yesterday and today", () => {
    expect(parseRelativeDate("posted 5d ago", now)).toBe("2026-12-16");
    expect(parseRelativeDate("2 weeks ago", now)).toBe("2026-12-07");
    expect(parseRelativeDate("1 month ago", now)).toBe("2026-11-21");
    expect(parseRelativeDate("posted yesterday", now)).toBe("2026-12-20");
    expect(parseRelativeDate("today", now)).toBe("2026-12-21");
  });

  it("requires 'ago' and returns null otherwise", () => {
    expect(parseRelativeDate("5 days from now", now)).toBeNull();
    expect(parseRelativeDate("no dates here", now)).toBeNull();
  });
});

describe("isExpired", () => {
  const now = new Date("2026-12-21T10:00:00Z");

  it("only expires on a known past date", () => {
    expect(isExpired("2026-12-20", now)).toBe(true);
    expect(isExpired("2026-12-21", now)).toBe(false);
    expect(isExpired("2026-12-22", now)).toBe(false);
    expect(isExpired(null, now)).toBe(false);
    expect(isExpired("garbage", now)).toBe(false);
  });
});
