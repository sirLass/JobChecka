/**
 * Message contracts between the extension contexts (content script, popup,
 * background service worker) and the web app (externally_connectable).
 * Pure types only, so they are safe to import anywhere.
 */

import type { CheckResult } from "@jobsafe/shared";

/** Supabase session handed over from the web app after sign-in. */
export interface SessionInfo {
  access_token: string;
  refresh_token?: string;
  /** Epoch milliseconds. */
  expires_at: number;
  email?: string;
}

/** What the popup remembers about each capture. */
export interface RecentCapture {
  jobId: string;
  title?: string;
  company?: string;
  riskLevel?: string;
  status?: string;
  source: string;
  capturedAt: string;
}

/** Payload the content script extracts for POST /api/jobs. */
export interface CapturePayload {
  source_platform: "jobstreet" | "indeed" | "manual";
  source_url?: string;
  title?: string;
  company_name?: string;
  location?: string;
  work_type?: string;
  salary_text?: string;
  description: string;
  contact_text?: string;
  adapter_version?: string;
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
}

export interface AdapterConfig {
  adapters: Record<string, boolean>;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  fetchedAt?: number;
}

export interface PopupState {
  signedIn: boolean;
  email?: string;
  apiBaseUrl: string;
  autoCheck: boolean;
  recent: RecentCapture[];
}

/** Messages handled by the background service worker. */
export type RequestMessage =
  | { type: "CAPTURE_JOB"; capture: CapturePayload }
  | { type: "CAPTURE_PASTE"; description: string; sourceUrl?: string }
  | { type: "POLL_CHECK"; jobId: string }
  | { type: "GET_STATE" }
  | { type: "SIGN_OUT" }
  | { type: "GET_ADAPTER_CONFIG"; force?: boolean }
  | { type: "SET_API_BASE_URL"; apiBaseUrl: string }
  | { type: "SET_AUTO_CHECK"; enabled: boolean };

/** Message the web app sends to the extension after login. */
export type ExternalMessage = { type: "AUTH_SESSION"; session: SessionInfo };

export type Response<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

/** Send a message to the background worker and unwrap the typed response. */
export function sendMessage<T = unknown>(message: RequestMessage): Promise<Response<T>> {
  return chrome.runtime.sendMessage(message) as Promise<Response<T>>;
}
