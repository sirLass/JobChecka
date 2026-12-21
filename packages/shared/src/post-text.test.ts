import { describe, expect, it } from "vitest";
import { isLinkOnly, splitLikelyPosts } from "./post-text.ts";

describe("isLinkOnly", () => {
  it("detects a paste that is just one URL", () => {
    expect(isLinkOnly("https://www.jobstreet.com.ph/job/123")).toBe(true);
    expect(isLinkOnly("  http://example.com/post?id=1  ")).toBe(true);
  });

  it("is false for empty text or text with content", () => {
    expect(isLinkOnly("")).toBe(false);
    expect(isLinkOnly("Apply here: https://example.com")).toBe(false);
    expect(isLinkOnly("https://example.com\nHiring cleaners")).toBe(false);
  });
});

describe("splitLikelyPosts", () => {
  it("returns one post for ordinary text", () => {
    const post =
      "Hiring cleaners. Requirements: 1 year experience. Send your resume to hr@acme.ph.";
    expect(splitLikelyPosts(post)).toEqual([post]);
  });

  it("splits on explicit separators", () => {
    const text = "Hiring: CSR\nDetails A\n\n---\n\nHiring: Warehouse\nDetails B";
    expect(splitLikelyPosts(text)).toHaveLength(2);
    expect(splitLikelyPosts(text)[1]).toContain("Warehouse");
  });

  it("splits when several hiring headers appear", () => {
    const text = [
      "Hiring: Customer Service Representative",
      "Quezon City, full-time. Send CV to hr@acme.ph.",
      "",
      "Hiring: Warehouse Associate",
      "Cavite. Walk-in interviews at the branch.",
    ].join("\n");
    const posts = splitLikelyPosts(text);
    expect(posts).toHaveLength(2);
    expect(posts[0]).toContain("Customer Service");
    expect(posts[1]).toContain("Warehouse");
  });

  it("does not split on a single header or a generic 'Position:' line", () => {
    const text = ["Hiring: Encoder", "Position: Data entry", "Tasks: typing, filing."].join("\n");
    expect(splitLikelyPosts(text)).toHaveLength(1);
  });

  it("handles empty text", () => {
    expect(splitLikelyPosts("   ")).toEqual([]);
  });
});
