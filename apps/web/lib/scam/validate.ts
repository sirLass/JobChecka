/**
 * Code-side guardrails for AI output (PRD 6.4, plan 7.3).
 *
 * The model's JSON is parsed, schema-checked, scanned for banned claims, and
 * every red flag must quote text that actually appears in the post or a tool
 * result. The final risk level can only be raised by the model, never lowered
 * below what the deterministic rules found.
 */

import {
  BANNED_CLAIM_TERMS,
  LIMITS_STATEMENT,
  type CheckResult,
  type Confidence,
  type Post,
  type RiskLevel,
} from "@jobsafe/shared";
import type { RuleHit } from "./rules.ts";
import { OutputSchema, type ModelOutput } from "./schema.ts";
import { confidenceFor } from "./score.ts";

const RISK_RANK: Record<RiskLevel, number> = { low_signals: 0, caution: 1, high_risk: 2 };

export function maxRisk(a: RiskLevel, b: RiskLevel): RiskLevel {
  return RISK_RANK[a] >= RISK_RANK[b] ? a : b;
}

/** All captured text the model was allowed to quote as evidence. */
export function buildPostText(post: Post): string {
  return [post.title, post.company, post.description, post.contact, post.salaryText, post.sourceUrl]
    .filter((value): value is string => Boolean(value && value.trim()))
    .join("\n");
}

/** Pull the first JSON object out of a model reply (tolerates fences/prose). */
export function extractJsonObject(content: string): unknown | null {
  const trimmed = content.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced?.[1] ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

/**
 * Normalize text before evidence matching: curly quotes/dashes to ASCII,
 * collapsed whitespace, lowercase. Real posts mix these freely.
 */
export function normalizeForMatch(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** True when `evidence` appears verbatim-ish in the allowed sources. */
export function evidenceSupported(evidence: string, sources: string): boolean {
  const needle = normalizeForMatch(evidence);
  if (needle.length < 3) return false;
  return normalizeForMatch(sources).includes(needle);
}

/** Banned "safe / legit / scam" style claims anywhere in the model text. */
export function bannedClaimsIn(output: ModelOutput): string[] {
  const text = [
    ...output.red_flags.flatMap((flag) => [flag.issue, flag.evidence]),
    ...output.missing_info,
    ...output.positive_signs,
    ...output.what_to_do,
    output.limits,
  ]
    .join("\n")
    .toLowerCase();
  return BANNED_CLAIM_TERMS.filter((term) => new RegExp(`\\b${term}\\b`, "i").test(text));
}

export interface ParseResult {
  ok: boolean;
  output?: ModelOutput;
  errors: string[];
}

/** Parse + schema-check a raw model reply. */
export function parseModelOutput(content: string): ParseResult {
  const raw = extractJsonObject(content);
  if (raw === null) return { ok: false, errors: ["Reply was not valid JSON."] };
  const parsed = OutputSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map(
        (issue) => `${issue.path.map(String).join(".") || "output"}: ${issue.message}`,
      ),
    };
  }
  return { ok: true, output: parsed.data, errors: [] };
}

export interface FinalizeContext {
  postText: string;
  toolText: string;
  /** Risk level from the deterministic rules. */
  rulesLevel: RiskLevel;
}

export interface FinalizeOutcome {
  result: CheckResult;
  /** Evidence quotes that were rejected because they were not in the sources. */
  droppedFlags: number;
}

/**
 * Turn a schema-valid model output into the stored result:
 * - drop red flags whose evidence cannot be found in the post/tool results
 * - final risk = max(rules, model, severity implied by surviving flags)
 * - always attach the product limits statement
 */
export function finalizeModelOutput(output: ModelOutput, ctx: FinalizeContext): FinalizeOutcome {
  const sources = `${ctx.postText}\n${ctx.toolText}`;
  const supported = output.red_flags.filter((flag) => evidenceSupported(flag.evidence, sources));
  const droppedFlags = output.red_flags.length - supported.length;

  const flagsLevel: RiskLevel = supported.some((flag) => flag.severity === "high")
    ? "high_risk"
    : supported.some((flag) => flag.severity === "medium")
      ? "caution"
      : "low_signals";

  // A model that reports "high risk" with no surviving evidence gets no say.
  const modelLevel: RiskLevel =
    supported.length === 0 && output.red_flags.length > 0 ? "low_signals" : output.risk_level;
  const risk = maxRisk(maxRisk(ctx.rulesLevel, modelLevel), flagsLevel);

  const confidence = downgradeConfidence(output.confidence, droppedFlags);

  return {
    droppedFlags,
    result: {
      risk_level: risk,
      confidence,
      red_flags: supported,
      missing_info: output.missing_info,
      positive_signs: output.positive_signs,
      what_to_do: output.what_to_do,
      limits: LIMITS_STATEMENT,
    },
  };
}

function downgradeConfidence(confidence: Confidence, droppedFlags: number): Confidence {
  if (droppedFlags === 0) return confidence;
  if (confidence === "high") return "medium";
  return "low";
}

/** Rules-only result used when AI is not configured or fails validation. */
export function rulesOnlyResult(ruleHits: RuleHit[], level: RiskLevel): CheckResult {
  return {
    risk_level: level,
    confidence: confidenceFor(level),
    red_flags: ruleHits.map((hit) => ({
      issue: hit.explanation,
      evidence: hit.evidence,
      severity: hit.severity,
    })),
    missing_info: [],
    positive_signs: [],
    what_to_do: [
      "Verify the employer on the SEC checker and, for overseas roles, the DMW licensed-agency list.",
      "Never pay any fee to apply or to start work.",
      "Do not share IDs, bank details, or one-time codes at the application stage.",
    ],
    limits: LIMITS_STATEMENT,
  };
}
