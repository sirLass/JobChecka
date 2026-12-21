import { defineConfig, devices } from "@playwright/test";

/**
 * E2E smoke tests for the dashboard.
 *
 * Authenticated flows (add job, check, status, export, delete) need a seeded
 * Supabase test project; the current specs cover what works without one.
 * Run: pnpm --filter @jobsafe/web test:e2e
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
