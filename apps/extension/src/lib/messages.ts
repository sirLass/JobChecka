/**
 * Message contracts between the extension contexts (side panel, background
 * service worker) and the web app (externally_connectable). Pure types only.
 */

import type { CheckResult, ExtractedJobFields } from "@jobsafe/shared";

/** Supabase session handed over from the web app after sign-in. */
export interface SessionInfo {
  access_token: string;
  refresh_token?: string;
  /** Epoch milliseconds. */
  expires_at: number;
  email?: string;
}

/** What the side panel remembers about each capture. */
export interface RecentCapture {
  jobId: string;
  title?: string;
  company?: string;
  riskLevel?: string;
  status?: string;
  source: string;
  capturedAt: string;
}

/** Payload the side panel sends for POST /api/jobs. */
export interface CapturePayload {
  source_platform: "jobstreet" | "indeed" | "manual";
  source_url?: string;
  title?: string;
  company_name?: string;
  location?: string;
  work_type?: string;
  salary_text?: string;
  /** Dates from the post (PRD 5.1 saved fields). */
  posted_at?: string;
  expires_at?: string;
  posted_at_approximate?: boolean;
  description: string;
  contact_text?: string;
}

/** Trimmed scam check row returned by the API. */
export interface CheckSummary {
  id?: string;
  risk_level?: string;
  confidence?: string;
  rules_fired?: unknown[];
  status?: string;
  used_ai?: boolean;
  result?: CheckResult | null;
  error?: string | null;
}

export interface CaptureResult {
  jobId: string;
  check: CheckSummary | null;
  status: string;
  dashboardUrl: string;
  duplicate?: boolean;
  /** Why AI did not run, when applicable (consent_required, daily_limit, ...). */
  reason?: string;
}

/** Public server config (Supabase URL/anon key for session refresh). */
export interface RemoteConfig {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  /** Sites with approved one-click capture; empty in v0.2. */
  captureSites?: string[];
  fetchedAt?: number;
}

/** AI-extracted fields from a pasted post (all optional, validated server-side). */
export type ExtractedFields = ExtractedJobFields;

export interface SidePanelState {
  signedIn: boolean;
  email?: string;
  apiBaseUrl: string;
  recent: RecentCapture[];
}

/** Messages handled by the background service worker. */
export type RequestMessage =
  | { type: "SAVE_JOB"; payload: CapturePayload }
  | { type: "EXTRACT_FIELDS"; description: string }
  | { type: "POLL_CHECK"; jobId: string }
  | { type: "GET_STATE" }
  | { type: "SIGN_OUT" }
  | { type: "SET_API_BASE_URL"; apiBaseUrl: string };

/** Message the web app sends to the extension after login. */
export type ExternalMessage = { type: "AUTH_SESSION"; session: SessionInfo };

export type Response<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

/** Send a message to the background worker and unwrap the typed response. */
export function sendMessage<T = unknown>(message: RequestMessage): Promise<Response<T>> {
  return chrome.runtime.sendMessage(message) as Promise<Response<T>>;
}
