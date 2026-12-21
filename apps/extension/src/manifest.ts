/**
 * Typed Manifest V3 definition (PRD v0.2). scripts/build.mjs writes it to
 * dist/manifest.json so the manifest can never drift from the code.
 *
 * The extension reads NO page content and requests NO access to job sites.
 * It is a side panel around the paste / screenshot / check flow:
 * - storage: session token, settings, recent captures
 * - sidePanel: the extension UI
 *
 * Permitted-site page capture (PRD 5.1, "later") is not implemented; if it
 * ever is, it must add host permissions only for approved sites with a remote
 * kill switch.
 */

export const EXTERNALLY_CONNECTABLE_ORIGINS = [
  "http://localhost:3000/*",
  "https://jobsafetracker.example/*",
];

export const manifest = {
  manifest_version: 3 as const,
  name: "JobSafe Tracker",
  version: "0.2.0",
  description:
    "Check a job post for warning signs and save it to your private JobSafe Tracker dashboard.",
  minimum_chrome_version: "116",
  permissions: ["storage", "sidePanel", "alarms"],
  // Requested at runtime only when the user enables risk-upgrade alerts.
  optional_permissions: ["notifications"],
  background: { service_worker: "background.js", type: "module" as const },
  action: {
    default_title: "JobSafe Tracker",
    default_icon: {
      "16": "icons/icon-16.png",
      "48": "icons/icon-48.png",
      "128": "icons/icon-128.png",
    },
  },
  icons: { "16": "icons/icon-16.png", "48": "icons/icon-48.png", "128": "icons/icon-128.png" },
  side_panel: { default_path: "sidepanel.html" },
  externally_connectable: { matches: EXTERNALLY_CONNECTABLE_ORIGINS },
  // No remote code. 'wasm-unsafe-eval' is required for Tesseract's local
  // WebAssembly OCR; the worker is loaded from the extension itself.
  content_security_policy: {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; worker-src 'self';",
  },
};
