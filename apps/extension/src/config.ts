/**
 * Extension-wide configuration defaults (PRD v0.2).
 *
 * The API base URL is stored in chrome.storage so a tester can point the
 * extension at a dev server; these constants are the fallbacks used until the
 * user changes it in the side panel.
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
  extract: "/api/extract",
  extensionConfig: "/api/extension/config",
} as const;

/** Refresh the small public server config at most hourly. */
export const REMOTE_CONFIG_TTL_MS = 60 * 60 * 1000;

/** How many recent captures the side panel remembers. */
export const MAX_RECENT_CAPTURES = 10;

/** Polling cadence for the "checking" result (PRD target: AI under 15 s). */
export const CHECK_POLL_INTERVAL_MS = 2500;
export const CHECK_POLL_MAX_ATTEMPTS = 12;

/** A session is refreshed when it expires within this window. */
export const SESSION_REFRESH_MARGIN_MS = 60 * 1000;

/** Screenshot limits (PRD 7: image size limits). */
export const MAX_SCREENSHOTS = 5;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/bmp"];
