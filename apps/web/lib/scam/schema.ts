import { z } from "zod";
import type { CheckResult } from "@jobsafe/shared";

/**
 * Zod schema for the model's structured output (PRD 6.2). The model is never
 * trusted: everything is parsed and then re-validated in code (validate.ts).
 */

const shortText = z.string().trim().min(1).max(400);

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
  missing_info: z.array(shortText).max(10),
  positive_signs: z.array(shortText).max(10),
  what_to_do: z.array(shortText).max(10),
  limits: z.string().max(400),
});

export type ModelOutput = z.infer<typeof OutputSchema>;

/** Shape stored in scam_checks.result and rendered by the UI. */
export type ValidatedResult = CheckResult;
