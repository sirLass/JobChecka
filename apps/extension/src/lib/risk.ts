/**
 * Risk ordering shared by the extension UI and the background check tracker.
 * Descriptive levels only: never "safe"/"scam".
 */

export type RiskLevel = "low_signals" | "caution" | "high_risk";

const RANK: Record<RiskLevel, number> = { low_signals: 0, caution: 1, high_risk: 2 };

/** Numeric rank for a risk level string (unknown values rank lowest). */
export function riskRank(level: string | null | undefined): number {
  return level && level in RANK ? RANK[level as RiskLevel] : 0;
}

/** True when `after` is strictly more severe than `before`. */
export function isRiskUpgrade(
  before: string | null | undefined,
  after: string | null | undefined,
): boolean {
  return riskRank(after) > riskRank(before);
}
