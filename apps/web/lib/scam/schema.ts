import { z } from "zod";
import type { CheckResult } from "@jobsafe/shared";

/**
 * Zod schema for the model's structured output (PRD 6.2). The model is never
 * trusted: everything is parsed and then re-validated in code (validate.ts).
 */

const shortText = z.string().trim().min(1).max(600);
const listText = z.string().trim().min(1).max(1000);

/** Advice lists: models sometimes return one string instead of an array. */
const stringList = (max = 10) =>
  z.preprocess((value) => {
    if (typeof value === "string") return value.trim() ? [value] : [];
    if (value === null || value === undefined) return [];
    return value;
  }, z.array(listText).max(max));

export const RedFlagSchema = z.object({
  issue: shortText,
  /** Exact quote from the post or a tool result; enforced in code. */
  evidence: shortText,
  severity: z.enum(["low", "medium", "high"]),
});

export const OutputSchema = z.object({
  risk_level: z.enum(["low_signals", "caution", "high_risk"]),
  confidence: z.enum(["low", "medium", "high"]),
  red_flags: z.array(RedFlagSchema).max(10),
  missing_info: stringList(),
  positive_signs: stringList(),
  what_to_do: stringList(),
  limits: z.string().max(400),
});

export type ModelOutput = z.infer<typeof OutputSchema>;

/** Shape stored in scam_checks.result and rendered by the UI. */
export type ValidatedResult = CheckResult;
