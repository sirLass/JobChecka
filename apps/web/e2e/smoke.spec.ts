import { expect, test } from "@playwright/test";

/**
 * Smoke coverage that needs no database or signed-in user.
 * Authenticated flows are added once a seeded test project exists.
 */

test("login page renders the sign-in form", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("JobSafe Tracker");
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByRole("button", { name: /sign-in link/i })).toBeVisible();
});

test("the extension config endpoint is public and minimal", async ({ request }) => {
  const response = await request.get("/api/extension/config");
  expect(response.status()).toBe(200);
  const body = (await response.json()) as Record<string, unknown>;
  expect(body.captureSites).toEqual([]);
  // Never expose server-only secrets to the extension.
  expect(body).not.toHaveProperty("serviceRoleKey");
  expect(body).not.toHaveProperty("groqApiKey");
});

test("responses carry a nonce-based CSP", async ({ request }) => {
  const response = await request.get("/login");
  const csp = response.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toMatch(/script-src 'self' 'nonce-[^']+'/);
  expect(csp).toContain("frame-ancestors 'none'");
});

test("unknown routes are 404", async ({ request }) => {
  const response = await request.get("/definitely-not-a-page");
  expect(response.status()).toBe(404);
});
