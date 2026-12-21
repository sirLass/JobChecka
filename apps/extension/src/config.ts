/**
 * Extension-wide configuration defaults.
 *
 * The API base URL is stored in chrome.storage so a tester can point the
 * extension at a dev server; these constants are the fallbacks used until the
 * user changes them in the popup.
 */

export const DEFAULT_API_BASE_URL = "http://localhost:3000";

export const WEB_PATHS = {
  login: "/login",
  dashboard: "/dashboard",
  newJob: "/dashboard/new",
  extensionAuth: "/extension-auth",
} as const;

export const API_PATHS = {
  jobs: "/api/jobs",
  jobCheck: (jobId: string) => `/api/jobs/${jobId}/check`,
  extensionConfig: "/api/extension/config",
} as const;

/** Cache adapter kill-switch flags for an hour. */
export const ADAPTER_CONFIG_TTL_MS = 60 * 60 * 1000;

/** How many recent captures the popup remembers. */
export const MAX_RECENT_CAPTURES = 10;

/** Polling cadence for the on-page "checking" panel (PRD 5.2.1 target: <15 s). */
export const CHECK_POLL_INTERVAL_MS = 2500;
export const CHECK_POLL_MAX_ATTEMPTS = 12;

/** A session is refreshed when it expires within this window. */
export const SESSION_REFRESH_MARGIN_MS = 60 * 1000;
