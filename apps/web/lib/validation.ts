import { z } from "zod";
import { MAX_DESCRIPTION_LENGTH } from "@jobsafe/shared";
import { isValidDateOnly } from "./scam/dates";

/**
 * Zod schemas for Phase 1 API routes (IMPLEMENTATION_PLAN section 8:
 * "require auth, validate with Zod, enforce size limits, rate limit per user").
 */

export const JOB_SOURCES = ["jobstreet", "indeed", "manual"] as const;

export const APPLICATION_STATUS_VALUES = [
  "saved",
  "applied",
  "interviewing",
  "offer",
  "rejected",
] as const;

/** Mirrors RISK_LEVELS in @jobsafe/shared, kept local for z.enum's tuple type. */
export const RISK_LEVEL_VALUES = ["low_signals", "caution", "high_risk"] as const;

/** http(s):// URL that parses; used for source_url fields. */
function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** YYYY-MM-DD that is a real calendar date. */
export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine(isValidDateOnly, { message: "Enter a real date" });

export const emailSchema = z.email("Enter a valid email address").max(254);

export const authMagicLinkSchema = z.object({
  email: emailSchema,
  /** Relative path to land on after the magic-link callback (must start with "/"). */
  next: z
    .string()
    .max(200)
    .refine((v) => v.startsWith("/") && !v.startsWith("//"), {
      message: "next must be a relative path starting with /",
    })
    .optional(),
});

export const jobCreateSchema = z.object({
  source_platform: z.enum(JOB_SOURCES).default("manual"),
  source_url: z
    .string()
    .max(2000)
    .refine(isHttpUrl, { message: "source_url must be an http(s) URL" })
    .optional(),
  title: z.string().trim().max(200).optional(),
  company_name: z.string().trim().max(200).optional(),
  location: z.string().trim().max(200).optional(),
  work_type: z.string().trim().max(100).optional(),
  salary_text: z.string().trim().max(200).optional(),
  description: z
    .string()
    .trim()
    .min(1, "Description is required")
    .max(
      MAX_DESCRIPTION_LENGTH,
      `Description must be at most ${MAX_DESCRIPTION_LENGTH} characters`,
    ),
  contact_text: z.string().trim().max(4000).optional(),
  /** Reported by the extension adapter that produced the capture (traceability). */
  adapter_version: z.string().trim().max(100).optional(),
  /** Dates from the post (PRD 5.1 saved fields). */
  posted_at: dateOnlySchema.optional(),
  expires_at: dateOnlySchema.optional(),
  posted_at_approximate: z.boolean().optional(),
});

export const jobPatchSchema = z.object({
  title: z.string().trim().max(200).optional(),
  company_name: z.string().trim().max(200).optional(),
  location: z.string().trim().max(200).optional(),
  work_type: z.string().trim().max(100).optional(),
  salary_text: z.string().trim().max(200).optional(),
  contact_text: z.string().trim().max(4000).optional(),
  source_url: z
    .string()
    .max(2000)
    .refine(isHttpUrl, { message: "source_url must be an http(s) URL" })
    .optional(),
  posted_at: dateOnlySchema.nullable().optional(),
  expires_at: dateOnlySchema.nullable().optional(),
  /** Application fields (go to the `applications` table, not `jobs`). */
  notes: z.string().trim().max(5000).optional(),
  status: z.enum(APPLICATION_STATUS_VALUES).optional(),
  applied_at: z.string().datetime({ offset: true }).optional(),
});

export const jobsListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  platform: z.enum(JOB_SOURCES).optional(),
  status: z.enum(APPLICATION_STATUS_VALUES).optional(),
  risk: z.enum(RISK_LEVEL_VALUES).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const reportCreateSchema = z.object({
  kind: z.enum(["scam", "false_alarm", "helpful"]),
  job_id: z.uuid().optional(),
  reason: z.string().trim().max(2000).optional(),
});

/** Admin: suspend (ban at the auth level) or unsuspend an account. */
export const adminSuspendSchema = z.object({
  suspended: z.boolean(),
});

/** Settings: per-user AI explanation toggle. */
export const aiChecksSchema = z.object({
  enabled: z.boolean(),
});

/** Settings: explicit consent before the first AI call (PRD 8.1). */
export const aiConsentSchema = z.object({
  consent: z.enum(["granted", "declined"]),
});

/** AI field extraction from a pasted / OCR'd post. */
export const extractFieldsSchema = z.object({
  kind: z.enum(["job_post", "application_email"]).default("job_post"),
  description: z
    .string()
    .trim()
    .min(1, "Description is required")
    .max(
      MAX_DESCRIPTION_LENGTH,
      `Description must be at most ${MAX_DESCRIPTION_LENGTH} characters`,
    ),
  /** Paste date (YYYY-MM-DD) used to convert relative posting dates. */
  pasted_at: dateOnlySchema.optional(),
});

/** Past application: a confirmation email plus optionally corrected fields. */
export const pastApplicationSchema = z.object({
  email_text: z.string().trim().min(1, "Paste the email first").max(MAX_DESCRIPTION_LENGTH),
  title: z.string().trim().max(200).optional(),
  company_name: z.string().trim().max(200).optional(),
  applied_at: z.string().datetime({ offset: true }).optional(),
  status: z.enum(APPLICATION_STATUS_VALUES).default("applied"),
});

/**
 * Guest check (PRD 5.8): anonymous, no persistence. The server always runs the
 * rules; AI runs only with explicit consent and within the server-enforced cap.
 */
export const guestCheckSchema = z.object({
  description: z.string().trim().min(1, "Paste the job post first").max(MAX_DESCRIPTION_LENGTH),
  title: z.string().trim().max(200).optional(),
  company_name: z.string().trim().max(200).optional(),
  location: z.string().trim().max(200).optional(),
  work_type: z.string().trim().max(100).optional(),
  salary_text: z.string().trim().max(200).optional(),
  source_url: z
    .string()
    .max(2000)
    .refine(isHttpUrl, { message: "source_url must be an http(s) URL" })
    .optional(),
  ai_consent: z.boolean().default(false),
});
