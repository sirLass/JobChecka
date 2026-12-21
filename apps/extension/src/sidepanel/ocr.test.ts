import { describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES, MAX_SCREENSHOTS } from "../config.ts";
import { validateImages } from "./ocr.ts";
import { cleanOcrText } from "./ocr-text.ts";

describe("cleanOcrText", () => {
  it("drops menu-only lines and the signed-in email", () => {
    const raw = [
      "Jobs",
      "Customer Service Representative",
      "me@example.com",
      "Apply now",
      "Quezon City · Full-time",
      "",
      "Send your resume to hr@acme.ph",
    ].join("\n");
    const cleaned = cleanOcrText(raw, "me@example.com");
    expect(cleaned).toContain("Customer Service Representative");
    expect(cleaned).toContain("hr@acme.ph");
    expect(cleaned).not.toContain("me@example.com");
    expect(cleaned.split("\n")).not.toContain("Jobs");
    expect(cleaned.split("\n")).not.toContain("Apply now");
  });

  it("caps the text at the shared 20k limit", () => {
    expect(cleanOcrText("line of text\n".repeat(5000)).length).toBeLessThanOrEqual(20_000);
  });
});

describe("validateImages", () => {
  const png = (size: number, name = "shot.png") => ({ name, size, type: "image/png" });

  it("accepts supported images and reports bad ones", () => {
    const { accepted, errors } = validateImages([
      png(1000),
      { name: "big.png", size: MAX_IMAGE_BYTES + 1, type: "image/png" },
      { name: "doc.pdf", size: 100, type: "application/pdf" },
    ]);
    expect(accepted).toHaveLength(1);
    expect(errors.join(" ")).toContain("big.png");
    expect(errors.join(" ")).toContain("doc.pdf");
  });

  it("enforces the screenshot cap", () => {
    const many = Array.from({ length: MAX_SCREENSHOTS + 2 }, (_, i) => png(10, `s${i}.png`));
    const { accepted, errors } = validateImages(many);
    expect(accepted).toHaveLength(MAX_SCREENSHOTS);
    expect(errors.join(" ")).toContain(`At most ${MAX_SCREENSHOTS}`);
  });
});
