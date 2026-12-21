import { expect, test } from "@playwright/test";

/**
 * Guest mode runs entirely in the browser (rules) plus a capped AI call, so it
 * is testable without a database.
 */

const SCAM_POST = [
  "Hiring: Home-based Encoder",
  "Earn PHP 15,000 per day! No experience needed. Limited slots only, apply now!",
  "Registration fee of PHP 850 for the training kit. Pay via GCash.",
  "Message us on Telegram: @fastHireNow for the interview.",
].join("\n");

test("guest check shows rule warnings without an account", async ({ page }) => {
  await page.goto("/try");
  await page.getByLabel("Job post text").fill(SCAM_POST);
  await page.getByText("Details (optional)").click();
  await page.getByLabel("Company", { exact: true }).fill("Fast Hire Online");
  await page.getByRole("button", { name: "Check the post" }).click();

  await expect(page.getByText("Warning signs found")).toBeVisible();
  await expect(page.getByText(/fee request/i)).toBeVisible();
  // Verification links come with the warnings, never behind a login.
  await expect(page.getByRole("link", { name: /SEC check/i })).toBeVisible();
  // AI needs explicit consent.
  await expect(page.getByRole("button", { name: /Get the AI explanation/i })).toBeDisabled();
});

test("guest can save up to the local limit and delete", async ({ page }) => {
  await page.goto("/try");
  await page.getByLabel("Job post text").fill(SCAM_POST);
  await page.getByRole("button", { name: "Check the post" }).click();
  await page.getByRole("button", { name: "Save in this browser" }).click();

  await expect(page.getByText("Saved in this browser (1/5)")).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Saved in this browser (0/5)")).toBeVisible();
});

test("link-only paste asks for the post text", async ({ page }) => {
  await page.goto("/try");
  await page.getByLabel("Job post text").fill("https://ph.indeed.com/viewjob?jk=abc123");
  await page.getByRole("button", { name: "Check the post" }).click();
  await expect(page.getByText(/only a link/i)).toBeVisible();
});
