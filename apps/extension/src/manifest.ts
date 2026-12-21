import { SUPPORTED_SITES } from "@jobsafe/shared";

/**
 * Typed Manifest V3 definition. scripts/build.mjs writes it to dist/manifest.json,
 * so the manifest can never drift from the source of truth in code.
 *
 * Permissions stay minimal (PRD 5.1 / 9):
 * - storage: session token, settings, recent captures
 * - activeTab: read the current tab only after the user clicks the extension
 * Host permissions are limited to the two supported job sites.
 */

const contentMatches = [...SUPPORTED_SITES.jobstreet, ...SUPPORTED_SITES.indeed];

/**
 * Origins allowed to hand a Supabase session to the extension
 * (`chrome.runtime.sendMessage(extensionId, ...)` from the web app).
 * Add the production dashboard origin here when it is deployed.
 */
export const EXTERNALLY_CONNECTABLE_ORIGINS = [
  "http://localhost:3000/*",
  "https://jobsafetracker.example/*",
];

export const manifest = {
  manifest_version: 3 as const,
  name: "JobSafe Tracker",
  version: "0.1.0",
  description:
    "Check a job post for warning signs and save it to your private JobSafe Tracker dashboard.",
  minimum_chrome_version: "116",
  permissions: ["storage", "activeTab"],
  host_permissions: contentMatches,
  background: { service_worker: "background.js", type: "module" as const },
  action: {
    default_popup: "popup.html",
    default_title: "JobSafe Tracker",
  },
  content_scripts: [
    {
      matches: contentMatches,
      js: ["content.js"],
      run_at: "document_idle" as const,
    },
  ],
  externally_connectable: { matches: EXTERNALLY_CONNECTABLE_ORIGINS },
  // MV3 already forbids remote code; state the strictest workable policy
  // explicitly (hardening, plan 10.1).
  content_security_policy: {
    extension_pages: "script-src 'self'; object-src 'none';",
  },
};
