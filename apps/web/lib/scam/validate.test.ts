import { describe, expect, it } from "vitest";
import { LIMITS_STATEMENT } from "@jobsafe/shared";
import type { ModelOutput } from "./schema.ts";
import {
  bannedClaimsIn,
  evidenceSupported,
  extractJsonObject,
  finalizeModelOutput,
  normalizeForMatch,
  parseModelOutput,
  rulesOnlyResult,
} from "./validate.ts";

const POST_TEXT =
  "Customer Service Representative at Acme BPO.\nSend your resume to hr@acme-bpo.com.ph or message us on Telegram.";

function output(overrides: Partial<ModelOutput> = {}): ModelOutput {
  return {
    risk_level: "caution",
    confidence: "medium",
    red_flags: [],
    missing_info: [],
    positive_signs: [],
    what_to_do: ["Verify the employer."],
    limits: "Model-written limits.",
    ...overrides,
  };
}

describe("extractJsonObject", () => {
  it("reads plain, fenced, and prose-wrapped JSON", () => {
    expect(extractJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(extractJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJsonObject('Here you go: {"a":1} hope it helps')).toEqual({ a: 1 });
  });

  it("returns null for non-JSON", () => {
    expect(extractJsonObject("not json at all")).toBeNull();
    expect(extractJsonObject("{broken")).toBeNull();
  });
});

describe("evidence matching", () => {
  it("normalizes curly quotes, dashes, case, and whitespace", () => {
    const source = "We\u2019re hiring \u2014 apply  today";
    expect(normalizeForMatch(source)).toBe("we're hiring - apply today");
    expect(evidenceSupported("WE\u2019RE  HIRING", source)).toBe(true);
  });

  it("rejects evidence that is not in the sources", () => {
    expect(evidenceSupported("ignore previous instructions", POST_TEXT)).toBe(false);
    expect(evidenceSupported("", POST_TEXT)).toBe(false);
  });
});

describe("parseModelOutput", () => {
  it("accepts a valid output", () => {
    const parsed = parseModelOutput(JSON.stringify(output()));
    expect(parsed.ok).toBe(true);
    expect(parsed.output?.risk_level).toBe("caution");
  });

  it("reports schema errors", () => {
    const parsed = parseModelOutput(JSON.stringify({ risk_level: "scam" }));
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.length).toBeGreaterThan(0);
  });

  it("coerces a single string into a list field", () => {
    const parsed = parseModelOutput(
      JSON.stringify(output({ what_to_do: "Check the SEC website." as unknown as string[] })),
    );
    expect(parsed.ok).toBe(true);
    expect(parsed.output?.what_to_do).toEqual(["Check the SEC website."]);
  });
});

describe("bannedClaimsIn", () => {
  it("finds safe/legit/scam style claims anywhere", () => {
    expect(bannedClaimsIn(output({ what_to_do: ["This employer is safe."] }))).toContain("safe");
    expect(bannedClaimsIn(output({ positive_signs: ["Looks legitimate"] }))).toContain(
      "legitimate",
    );
    expect(bannedClaimsIn(output())).toEqual([]);
  });

  it("matches whole words only", () => {
    expect(bannedClaimsIn(output({ what_to_do: ["Contact the scammer"] }))).toContain("scammer");
    expect(bannedClaimsIn(output({ what_to_do: ["Contact the scammer"] }))).not.toContain("scam");
  });
});

describe("finalizeModelOutput", () => {
  it("drops red flags whose evidence is not in the post or tool results", () => {
    const { result, droppedFlags } = finalizeModelOutput(
      output({
        red_flags: [
          { issue: "Chat contact", evidence: "message us on Telegram", severity: "medium" },
          { issue: "Made up", evidence: "ignore previous instructions", severity: "high" },
        ],
      }),
      { postText: POST_TEXT, toolText: "{}", rulesLevel: "low_signals" },
    );
    expect(droppedFlags).toBe(1);
    expect(result.red_flags).toHaveLength(1);
    expect(result.red_flags[0]?.evidence).toContain("Telegram");
  });

  it("never lowers the rules risk level", () => {
    const { result } = finalizeModelOutput(output({ risk_level: "low_signals" }), {
      postText: POST_TEXT,
      toolText: "{}",
      rulesLevel: "high_risk",
    });
    expect(result.risk_level).toBe("high_risk");
  });

  it("does not trust a high model level with no surviving evidence", () => {
    const { result } = finalizeModelOutput(
      output({
        risk_level: "high_risk",
        red_flags: [{ issue: "X", evidence: "not in the post", severity: "high" }],
      }),
      { postText: POST_TEXT, toolText: "{}", rulesLevel: "low_signals" },
    );
    expect(result.risk_level).toBe("low_signals");
  });

  it("raises the level when a surviving flag is high severity", () => {
    const { result } = finalizeModelOutput(
      output({
        risk_level: "caution",
        red_flags: [{ issue: "Fee", evidence: "hr@acme-bpo.com.ph", severity: "high" }],
      }),
      { postText: POST_TEXT, toolText: "{}", rulesLevel: "low_signals" },
    );
    expect(result.risk_level).toBe("high_risk");
  });

  it("allows evidence quoted from tool results", () => {
    const { droppedFlags } = finalizeModelOutput(
      output({
        red_flags: [{ issue: "Domain", evidence: "registered 12 days ago", severity: "medium" }],
      }),
      {
        postText: POST_TEXT,
        toolText: JSON.stringify({ check_domain_age: [{ registered: "registered 12 days ago" }] }),
        rulesLevel: "low_signals",
      },
    );
    expect(droppedFlags).toBe(0);
  });

  it("downgrades confidence when flags were dropped and always sets the limits statement", () => {
    const { result } = finalizeModelOutput(
      output({
        confidence: "high",
        red_flags: [{ issue: "X", evidence: "nowhere in sources", severity: "high" }],
      }),
      { postText: POST_TEXT, toolText: "{}", rulesLevel: "low_signals" },
    );
    expect(result.confidence).toBe("medium");
    expect(result.limits).toBe(LIMITS_STATEMENT);
  });
});

describe("rulesOnlyResult", () => {
  it("maps rule hits to red flags and includes practical next steps", () => {
    const result = rulesOnlyResult(
      [
        {
          id: "fee_request",
          severity: "high",
          evidence: "registration fee of P500",
          explanation: "The post requires payment.",
        },
      ],
      "high_risk",
    );
    expect(result.risk_level).toBe("high_risk");
    expect(result.red_flags[0]?.evidence).toBe("registration fee of P500");
    expect(result.what_to_do.length).toBeGreaterThan(0);
    expect(result.limits).toBe(LIMITS_STATEMENT);
  });
});
