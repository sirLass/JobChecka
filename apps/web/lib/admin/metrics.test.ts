import { describe, expect, it } from "vitest";
import { estimateCostUsd, summarizeAlerts, sumUsage, type AdminMetrics } from "./metrics.ts";

describe("sumUsage", () => {
  it("sums tokens and averages durations, skipping nulls", () => {
    const summary = sumUsage([
      { prompt_tokens: 100, completion_tokens: 20, duration_ms: 1000 },
      { prompt_tokens: 50, completion_tokens: 10, duration_ms: 3000 },
      { prompt_tokens: null, completion_tokens: null, duration_ms: null },
    ]);
    expect(summary.promptTokens).toBe(150);
    expect(summary.completionTokens).toBe(30);
    expect(summary.totalTokens).toBe(180);
    expect(summary.avgDurationMs).toBe(2000);
  });

  it("returns null duration when no row has one", () => {
    expect(sumUsage([]).avgDurationMs).toBeNull();
  });
});

describe("estimateCostUsd", () => {
  it("prices per million tokens", () => {
    expect(estimateCostUsd(1_000_000, 0, 0.59, 0.79)).toBeCloseTo(0.59);
    expect(estimateCostUsd(0, 500_000, 0.59, 0.79)).toBeCloseTo(0.395);
    expect(estimateCostUsd(1000, 1000, 0, 0)).toBe(0);
  });
});

function metrics(overrides: Partial<AdminMetrics["checks"]> = {}): AdminMetrics {
  return {
    users: { total: 0, suspended: 0, new7d: 0, dau: 0, wau: 0, mau: 0 },
    jobs: { total: 0, last7d: 0, bySource7d: {} },
    checks: {
      total: 0,
      last7d: 0,
      pending: 0,
      failed7d: 0,
      byRisk30d: {},
      aiCallsToday: 0,
      aiCalls7d: 0,
      usage7d: { promptTokens: 0, completionTokens: 0, totalTokens: 0, avgDurationMs: null },
      ...overrides,
    },
    reports: { pending: 0, last7d: 0 },
    audit: { lastActionAt: null },
  };
}

describe("summarizeAlerts", () => {
  it("is quiet when everything is under the thresholds", () => {
    expect(summarizeAlerts(metrics()).level).toBe("ok");
  });

  it("reports each crossed threshold", () => {
    const summary = summarizeAlerts(metrics({ failed7d: 6, pending: 30, aiCallsToday: 500 }));
    expect(summary.level).toBe("warn");
    expect(summary.messages).toHaveLength(3);
  });
});
