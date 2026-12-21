/**
 * Content script: on supported job detail pages, mounts the "Check & Save"
 * button, extracts the post with the site adapter, and shows the rules result
 * immediately while the background AI check is polled to completion.
 */

import { CHECK_POLL_INTERVAL_MS, CHECK_POLL_MAX_ATTEMPTS, WEB_PATHS } from "../config.ts";
import {
  sendMessage,
  type AdapterConfig,
  type CapturePayload,
  type CaptureResult,
  type CheckSummary,
  type PopupState,
} from "../lib/messages.ts";
import { pickAdapter } from "./adapters/index.ts";
import { mountUi, type ContentUi, type UiSection } from "./ui.ts";

interface RuleLike {
  id?: string;
  severity?: string;
  evidence?: string;
  explanation?: string;
}

interface AiResultLike {
  risk_level?: string;
  confidence?: string;
  red_flags?: { issue?: string; evidence?: string; severity?: string }[];
  missing_info?: string[];
  positive_signs?: string[];
  what_to_do?: string[];
  limits?: string;
}

const RISK_LABELS: Record<string, { label: string; tone: "ok" | "warn" | "danger" }> = {
  high_risk: { label: "Warning signs found", tone: "danger" },
  caution: { label: "Some warning signs", tone: "warn" },
  low_signals: { label: "No red flags found", tone: "ok" },
};

const RULE_LABELS: Record<string, string> = {
  fee_request: "Fee request",
  off_platform_chat: "Off-platform chat",
  free_email: "Free email contact",
  email_website_mismatch: "Email/website mismatch",
  unrealistic_pay: "Unrealistic pay",
  vague_duties: "Vague duties",
  missing_identity: "Missing identity",
  urgency_pressure: "Urgency pressure",
  sensitive_data: "Sensitive data requests",
  suspicious_link: "Suspicious link",
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rulesSections(check: CheckSummary): UiSection[] {
  const hits = (Array.isArray(check.rules_fired) ? check.rules_fired : []) as RuleLike[];
  if (hits.length === 0) return [];
  return [
    {
      title: "What the rules noticed",
      items: hits.slice(0, 4).map((hit) => ({
        tag: RULE_LABELS[hit.id ?? ""] ?? hit.id,
        text: hit.explanation ?? "",
        quote: hit.evidence,
      })),
    },
  ];
}

function aiSections(check: CheckSummary): UiSection[] {
  const result = check.result as AiResultLike | null | undefined;
  if (!result) return [];
  const sections: UiSection[] = [];
  if (result.red_flags?.length) {
    sections.push({
      title: "Red flags (AI explanation)",
      items: result.red_flags.slice(0, 5).map((flag) => ({
        tag: flag.severity,
        text: flag.issue ?? "",
        quote: flag.evidence,
      })),
    });
  }
  if (result.what_to_do?.length) {
    sections.push({
      title: "What to do next",
      items: result.what_to_do.slice(0, 5).map((text) => ({ text })),
    });
  }
  if (result.missing_info?.length) {
    sections.push({
      title: "Missing information",
      items: result.missing_info.slice(0, 5).map((text) => ({ text })),
    });
  }
  if (result.positive_signs?.length) {
    sections.push({
      title: "Positive signs",
      items: result.positive_signs.slice(0, 5).map((text) => ({ text })),
    });
  }
  return sections;
}

function renderCheck(ui: ContentUi, check: CheckSummary, dashboardUrl: string, busy = false): void {
  const risk = RISK_LABELS[check.risk_level ?? ""] ?? {
    label: "Check saved",
    tone: "info" as const,
  };
  const result = check.result as AiResultLike | null | undefined;
  ui.render({
    heading: "JobSafe Tracker",
    tone: risk.tone,
    badge: risk.label,
    body:
      check.status === "failed"
        ? "The deeper check did not finish. The rules result below still applies."
        : result
          ? `Confidence: ${result.confidence ?? check.confidence ?? "low"}.`
          : `Confidence: ${check.confidence ?? "low"}.`,
    sections: [...rulesSections(check), ...aiSections(check)],
    link: { label: "Open in dashboard", href: dashboardUrl },
    busy,
  });
}

async function pollCheck(
  ui: ContentUi,
  jobId: string,
  dashboardUrl: string,
  initial: CheckSummary | null,
): Promise<void> {
  if (!initial || initial.status !== "pending") {
    if (initial) renderCheck(ui, initial, dashboardUrl);
    return;
  }
  renderCheck(ui, initial, dashboardUrl, true);
  for (let attempt = 0; attempt < CHECK_POLL_MAX_ATTEMPTS; attempt++) {
    await sleep(CHECK_POLL_INTERVAL_MS);
    const response = await sendMessage<CheckSummary | null>({ type: "POLL_CHECK", jobId });
    if (!response.ok || !response.data) continue;
    const check = response.data;
    if (check.status === "done" || check.status === "failed") {
      renderCheck(ui, check, dashboardUrl);
      return;
    }
    renderCheck(ui, check, dashboardUrl, true);
  }
  // Still running: keep the rules result visible and point at the dashboard.
  if (initial) renderCheck(ui, initial, dashboardUrl);
}

async function main(): Promise<void> {
  const adapter = pickAdapter(new URL(location.href));
  if (!adapter || !adapter.isJobPage(document)) return;

  const config = await sendMessage<AdapterConfig>({ type: "GET_ADAPTER_CONFIG" });
  if (config.ok && config.data.adapters[adapter.id] === false) return;

  const state = await sendMessage<PopupState>({ type: "GET_STATE" });
  const apiBaseUrl = state.ok ? state.data.apiBaseUrl : "";
  const autoCheck = state.ok && state.data.autoCheck;

  let running = false;
  const ui = mountUi(() => void runCheck(false));

  async function runCheck(auto: boolean): Promise<void> {
    if (running) return;
    running = true;
    ui.checkButton.disabled = true;
    ui.render({ heading: "JobSafe Tracker", tone: "info", badge: "Checking…", busy: true });

    const extracted = adapter!.extract(document);
    const payload: CapturePayload = {
      ...extracted,
      source_platform: extracted.source_platform ?? adapter!.id,
      source_url: location.href,
      description: extracted.description ?? "",
    };

    if (!payload.description) {
      // Editable fallback: pre-fill the dashboard form with whatever metadata
      // was readable. Only short fields go in the URL, never the post body.
      const prefill = new URLSearchParams({ source_url: location.href });
      for (const key of [
        "title",
        "company_name",
        "location",
        "work_type",
        "salary_text",
      ] as const) {
        const value = payload[key];
        if (value) prefill.set(key, value.slice(0, 500));
      }
      ui.render({
        heading: "Could not read this page",
        tone: "warn",
        body: "The job post text was not found. The site layout may have changed.",
        link: apiBaseUrl
          ? {
              label: "Open the paste form (pre-filled)",
              href: `${apiBaseUrl}${WEB_PATHS.newJob}?${prefill.toString()}`,
            }
          : undefined,
      });
      ui.checkButton.disabled = false;
      running = false;
      return;
    }

    const response = await sendMessage<CaptureResult>({ type: "CAPTURE_JOB", capture: payload });
    if (!response.ok) {
      const needsSignIn = /sign in/i.test(response.error);
      ui.render({
        heading: needsSignIn ? "Sign in to save this job" : "Could not save this job",
        tone: "warn",
        body: response.error,
        link: apiBaseUrl
          ? {
              label: needsSignIn ? "Open the sign-in page" : "Open the dashboard",
              href: `${apiBaseUrl}${needsSignIn ? WEB_PATHS.login : WEB_PATHS.dashboard}`,
            }
          : undefined,
      });
      ui.checkButton.disabled = false;
      running = false;
      return;
    }

    const { jobId, check, dashboardUrl } = response.data;
    await pollCheck(ui, jobId, dashboardUrl, check);
    if (auto) ui.checkButton.disabled = true;
    else ui.checkButton.disabled = false;
    running = false;
  }

  if (autoCheck) {
    const key = `jobsafe:auto:${location.href}`;
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      void runCheck(true);
    }
  }
}

void main();
