import { describe, expect, it } from "vitest";
import { cleanDescription, cleanField, htmlToText, stripInvisible } from "./sanitize.ts";
import { loadFixture } from "./adapters/test-utils.ts";

describe("sanitize", () => {
  it("removes invisible and control characters", () => {
    // Control chars become spaces (word separators); cleanField trims later.
    expect(stripInvisible("he\u200Bllo\u202Eworld\u0000").trim()).toBe("helloworld");
  });

  it("converts HTML to readable text and drops scripts", () => {
    loadFixture("indeed-job.html"); // installs DOMParser
    const text = htmlToText(
      "<p>Hello <b>world</b></p><script>alert(1)</script><style>p{color:red}</style>",
    );
    expect(text).toBe("Hello world");
    expect(text).not.toContain("alert");
    expect(text).not.toContain("color");
  });

  it("cleans fields: trims, collapses whitespace, caps length", () => {
    expect(cleanField("  a\n\n  b   c  ")).toBe("a\n\nb c");
    expect(cleanField("")).toBeUndefined();
    expect(cleanField("x".repeat(100), 10)).toBe("x".repeat(10));
    expect(cleanField(42)).toBeUndefined();
  });

  it("caps descriptions at the shared 20k limit", () => {
    expect(cleanDescription("y".repeat(25_000))?.length).toBe(20_000);
  });
});
