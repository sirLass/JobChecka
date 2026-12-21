import { describe, expect, it } from "vitest";
import { isRiskUpgrade, riskRank } from "./risk.ts";

describe("risk ordering", () => {
  it("ranks low < caution < high", () => {
    expect(riskRank("low_signals")).toBeLessThan(riskRank("caution"));
    expect(riskRank("caution")).toBeLessThan(riskRank("high_risk"));
    expect(riskRank(undefined)).toBe(0);
    expect(riskRank("something-else")).toBe(0);
  });

  it("only counts strictly stronger levels as an upgrade", () => {
    expect(isRiskUpgrade("low_signals", "high_risk")).toBe(true);
    expect(isRiskUpgrade("caution", "caution")).toBe(false);
    expect(isRiskUpgrade("high_risk", "caution")).toBe(false);
    expect(isRiskUpgrade(undefined, "caution")).toBe(true);
  });
});
