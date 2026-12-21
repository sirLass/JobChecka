/**
 * Side panel (PRD v0.2): paste or OCR a job post, review the text, save it,
 * and watch the rules + AI check finish. No page content is ever read.
 * All captured text is rendered with textContent, never as HTML.
 */

import { isLinkOnly, parseJobLink, splitLikelyPosts } from "@jobsafe/shared";
import { CHECK_POLL_INTERVAL_MS, CHECK_POLL_MAX_ATTEMPTS } from "../config.ts";
import {
  sendMessage,
  type CapturePayload,
  type CaptureResult,
  type CheckSummary,
  type ExtractedFields,
  type SidePanelState,
} from "../lib/messages.ts";
import { getNotificationsEnabled, setNotificationsEnabled } from "../lib/storage.ts";
import { recognizeImages, validateImages } from "./ocr.ts";
import { cleanOcrText } from "./ocr-text.ts";

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id} in sidepanel.html`);
  return node as T;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const ui = {
  authLine: byId<HTMLParagraphElement>("auth-line"),
  signIn: byId<HTMLButtonElement>("sign-in"),
  signOut: byId<HTMLButtonElement>("sign-out"),
  openDashboard: byId<HTMLButtonElement>("open-dashboard"),
  postText: byId<HTMLTextAreaElement>("post-text"),
  linkUrl: byId<HTMLInputElement>("link-url"),
  linkInfo: byId<HTMLParagraphElement>("link-info"),
  imageInput: byId<HTMLInputElement>("image-input"),
  imageList: byId<HTMLUListElement>("image-list"),
  ocrButton: byId<HTMLButtonElement>("ocr-button"),
  ocrStatus: byId<HTMLParagraphElement>("ocr-status"),
  fieldTitle: byId<HTMLInputElement>("field-title"),
  fieldCompany: byId<HTMLInputElement>("field-company"),
  fieldLocation: byId<HTMLInputElement>("field-location"),
  fieldWorkType: byId<HTMLInputElement>("field-work-type"),
  fieldSalary: byId<HTMLInputElement>("field-salary"),
  fieldPosted: byId<HTMLInputElement>("field-posted"),
  fieldExpires: byId<HTMLInputElement>("field-expires"),
  saveButton: byId<HTMLButtonElement>("save-button"),
  saveStatus: byId<HTMLParagraphElement>("save-status"),
  result: byId<HTMLDivElement>("result"),
  recentList: byId<HTMLUListElement>("recent-list"),
  recentEmpty: byId<HTMLParagraphElement>("recent-empty"),
  apiBase: byId<HTMLInputElement>("api-base"),
  saveServer: byId<HTMLButtonElement>("save-server"),
  settingsStatus: byId<HTMLParagraphElement>("settings-status"),
  notifyRisk: byId<HTMLInputElement>("notify-risk"),
};

const SOURCE_LABELS: Record<string, string> = {
  jobstreet: "JobStreet",
  indeed: "Indeed",
  other: "Other site",
};

const RISK_VIEW: Record<string, { label: string; className: string }> = {
  high_risk: { label: "Warning signs found", className: "risk-high" },
  caution: { label: "Some warning signs", className: "risk-caution" },
  low_signals: { label: "No red flags found", className: "risk-low" },
};

let state: SidePanelState | null = null;
let images: File[] = [];
let ocrBusy = false;
let polling = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// State + recent captures
// ---------------------------------------------------------------------------

function renderRecent(current: SidePanelState): void {
  ui.recentList.replaceChildren();
  ui.recentEmpty.hidden = current.recent.length > 0;
  for (const capture of current.recent) {
    const item = element("li");
    const link = element("a");
    link.href = `${current.apiBaseUrl}/dashboard/jobs/${capture.jobId}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    const title = element("div", "title", capture.title || "Untitled job");
    const meta = element("div", "meta");
    if (capture.riskLevel) {
      const risk = element(
        "span",
        `risk ${capture.riskLevel}`,
        RISK_VIEW[capture.riskLevel]?.label ?? capture.riskLevel,
      );
      meta.append(risk);
    }
    meta.append(element("span", undefined, capture.source));
    link.append(title, meta);
    item.append(link);
    ui.recentList.append(item);
  }
}

async function refresh(): Promise<void> {
  const response = await sendMessage<SidePanelState>({ type: "GET_STATE" });
  if (!response.ok) {
    ui.authLine.textContent = response.error;
    return;
  }
  state = response.data;
  ui.authLine.textContent = state.signedIn
    ? `Signed in${state.email ? ` as ${state.email}` : ""}.`
    : "Not signed in. Sign in to save checks.";
  ui.signIn.hidden = state.signedIn;
  ui.signOut.hidden = !state.signedIn;
  if (document.activeElement !== ui.apiBase) ui.apiBase.value = state.apiBaseUrl;
  ui.notifyRisk.checked = await getNotificationsEnabled();
  renderRecent(state);
}

// ---------------------------------------------------------------------------
// Screenshots + OCR
// ---------------------------------------------------------------------------

function renderImages(): void {
  ui.imageList.replaceChildren();
  images.forEach((file, index) => {
    const item = element("li");
    item.append(element("span", undefined, `${file.name} (${Math.round(file.size / 1024)} KB)`));
    const remove = element("button", "remove", "×");
    remove.type = "button";
    remove.setAttribute("aria-label", `Remove ${file.name}`);
    remove.addEventListener("click", () => {
      images.splice(index, 1);
      renderImages();
    });
    item.append(remove);
    ui.imageList.append(item);
  });
  ui.ocrButton.disabled = images.length === 0 || ocrBusy;
}

function addImages(files: File[]): void {
  const { accepted, errors } = validateImages(files, images.length);
  images.push(...(accepted as File[]));
  renderImages();
  if (errors.length > 0) ui.ocrStatus.textContent = errors.join(" ");
}

ui.imageInput.addEventListener("change", () => {
  addImages([...(ui.imageInput.files ?? [])]);
  ui.imageInput.value = "";
});

// Pasted screenshots (Ctrl+V with an image on the clipboard).
document.addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
    file.type.startsWith("image/"),
  );
  if (files.length > 0) addImages(files);
});

ui.ocrButton.addEventListener("click", async () => {
  if (images.length === 0 || ocrBusy) return;
  ocrBusy = true;
  renderImages();
  ui.ocrStatus.textContent = "Starting OCR…";
  try {
    const raw = await recognizeImages(images, ({ label, ratio }) => {
      ui.ocrStatus.textContent = `${label} ${Math.round(ratio * 100)}%`;
    });
    const cleaned = cleanOcrText(raw, state?.email);
    if (cleaned) {
      ui.postText.value = [ui.postText.value.trim(), cleaned].filter(Boolean).join("\n\n");
      ui.ocrStatus.textContent = "Screenshots read. Review and correct the text before saving.";
      images = [];
    } else {
      ui.ocrStatus.textContent = "No text found in the screenshots.";
    }
  } catch {
    ui.ocrStatus.textContent =
      "OCR failed. Try a clearer screenshot, or paste the post text instead.";
  } finally {
    ocrBusy = false;
    renderImages();
  }
});

// ---------------------------------------------------------------------------
// Link field
// ---------------------------------------------------------------------------

ui.linkUrl.addEventListener("input", () => {
  const raw = ui.linkUrl.value.trim();
  if (!raw) {
    ui.linkInfo.hidden = true;
    return;
  }
  const parsed = parseJobLink(raw);
  ui.linkInfo.hidden = false;
  ui.linkInfo.textContent = parsed
    ? `Detected: ${SOURCE_LABELS[parsed.source] ?? parsed.source}${parsed.jobId ? ` · job ${parsed.jobId}` : ""}. Tracking parameters are removed when saved.`
    : "Not a valid link - it will be ignored.";
});

// ---------------------------------------------------------------------------
// Details fields
// ---------------------------------------------------------------------------

const FIELD_INPUTS: Record<
  "title" | "company_name" | "location" | "work_type" | "salary_text" | "posted_at" | "expires_at",
  HTMLInputElement
> = {
  title: ui.fieldTitle,
  company_name: ui.fieldCompany,
  location: ui.fieldLocation,
  work_type: ui.fieldWorkType,
  salary_text: ui.fieldSalary,
  posted_at: ui.fieldPosted,
  expires_at: ui.fieldExpires,
};

type EditableFieldKey = keyof typeof FIELD_INPUTS;

/** Set when posted_at came from a relative phrase; cleared on manual edit. */
let postedAtApproximate = false;
ui.fieldPosted.addEventListener("input", () => {
  postedAtApproximate = false;
});

function readFields(): ExtractedFields {
  const fields: ExtractedFields = {};
  for (const [key, input] of Object.entries(FIELD_INPUTS) as [
    EditableFieldKey,
    HTMLInputElement,
  ][]) {
    const value = input.value.trim();
    if (value) fields[key] = value;
  }
  if (postedAtApproximate && fields.posted_at) fields.posted_at_approximate = true;
  return fields;
}

function fillFields(fields: ExtractedFields): void {
  const postedWasEmpty = !ui.fieldPosted.value.trim();
  for (const [key, input] of Object.entries(FIELD_INPUTS) as [
    EditableFieldKey,
    HTMLInputElement,
  ][]) {
    const value = fields[key];
    if (value && !input.value.trim()) input.value = value;
  }
  if (postedWasEmpty && fields.posted_at_approximate) postedAtApproximate = true;
}

// ---------------------------------------------------------------------------
// Result rendering + polling
// ---------------------------------------------------------------------------

interface RuleLike {
  id?: string;
  severity?: string;
  evidence?: string;
  explanation?: string;
}

function renderCheck(container: HTMLElement, check: CheckSummary, dashboardUrl: string): void {
  const view = RISK_VIEW[check.risk_level ?? ""] ?? {
    label: "Check saved",
    className: "",
  };
  const box = element("div", `result ${view.className}`);
  box.append(element("p", "result-heading", view.label));

  const hits = (Array.isArray(check.rules_fired) ? check.rules_fired : []) as RuleLike[];
  if (hits.length > 0) {
    box.append(element("h3", undefined, "What the rules noticed"));
    for (const hit of hits.slice(0, 4)) {
      const item = element("div", "item");
      item.append(element("p", undefined, hit.explanation ?? ""));
      if (hit.evidence) item.append(element("blockquote", undefined, `“${hit.evidence}”`));
      box.append(item);
    }
  }

  const ai = check.result;
  if (ai?.red_flags?.length) {
    box.append(element("h3", undefined, "Red flags (AI explanation)"));
    for (const flag of ai.red_flags.slice(0, 5)) {
      const item = element("div", "item");
      item.append(element("p", undefined, flag.issue));
      if (flag.evidence) item.append(element("blockquote", undefined, `“${flag.evidence}”`));
      box.append(item);
    }
  }
  if (ai?.what_to_do?.length) {
    box.append(element("h3", undefined, "What to do next"));
    for (const text of ai.what_to_do.slice(0, 5)) {
      box.append(element("div", "item", text));
    }
  }

  if (check.status === "pending" || check.status === "running") {
    box.append(element("p", "muted", "The deeper AI check is still running…"));
  }
  if (check.status === "failed") {
    box.append(element("p", "muted", "The deeper check did not finish. The rules result applies."));
  }

  const link = element("a", undefined, "Open in dashboard");
  link.href = dashboardUrl;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  box.append(link);

  container.replaceChildren(box);
}

async function pollCheck(capture: CaptureResult): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    for (let attempt = 0; attempt < CHECK_POLL_MAX_ATTEMPTS; attempt++) {
      await sleep(CHECK_POLL_INTERVAL_MS);
      const response = await sendMessage<CheckSummary | null>({
        type: "POLL_CHECK",
        jobId: capture.jobId,
      });
      if (!response.ok || !response.data) continue;
      const check = response.data;
      if (check.status === "done" || check.status === "failed") {
        renderCheck(ui.result, check, capture.dashboardUrl);
        return;
      }
    }
  } finally {
    polling = false;
  }
}

// ---------------------------------------------------------------------------
// Save
// ---------------------------------------------------------------------------

/** Several posts in one paste: let the user choose before checking (PRD 5.1). */
function renderPostPicker(posts: string[]): void {
  ui.result.replaceChildren();
  const box = element("div", "result");
  box.append(element("p", "result-heading", "Several posts found"));
  box.append(element("p", "muted", "Choose the one you want to check:"));
  posts.forEach((postText, index) => {
    const preview = postText.replace(/\s+/g, " ").slice(0, 90);
    const button = element("button", "picker", `Post ${index + 1}: ${preview}…`);
    button.type = "button";
    button.addEventListener("click", () => {
      ui.postText.value = postText;
      ui.result.replaceChildren();
      ui.saveStatus.textContent = "Post selected. Review it, then click Check & save.";
    });
    box.append(button);
  });
  ui.result.append(box);
}

ui.saveButton.addEventListener("click", async () => {
  const description = ui.postText.value.trim();
  if (!description) {
    ui.saveStatus.textContent = "Paste the job post (or read a screenshot) first.";
    return;
  }
  if (isLinkOnly(description)) {
    ui.saveStatus.textContent =
      "That's only a link. Copy the job post text (Ctrl+A, Ctrl+C on the job page) and paste it here.";
    return;
  }
  const posts = splitLikelyPosts(description);
  if (posts.length > 1) {
    renderPostPicker(posts);
    ui.saveStatus.textContent = "Several posts found - choose which one to check.";
    return;
  }

  ui.saveButton.disabled = true;
  ui.result.replaceChildren();
  ui.saveStatus.textContent = "Checking…";

  try {
    const fields = readFields();
    if (!fields.title && !fields.company_name) {
      // PRD 5.1 step 4: AI extracts fields; every value is validated against
      // the input server-side (invented values are dropped).
      const extracted = await sendMessage<ExtractedFields>({
        type: "EXTRACT_FIELDS",
        description,
      });
      if (extracted.ok) fillFields(extracted.data);
    }

    const parsed = ui.linkUrl.value.trim() ? parseJobLink(ui.linkUrl.value) : null;
    const payload: CapturePayload = {
      source_platform: parsed && parsed.source !== "other" ? parsed.source : "manual",
      source_url: parsed?.cleanUrl,
      description,
      ...readFields(),
    };

    const response = await sendMessage<CaptureResult>({ type: "SAVE_JOB", payload });
    if (!response.ok) {
      ui.saveStatus.textContent = response.error;
      return;
    }

    const capture = response.data;
    ui.saveStatus.textContent = capture.duplicate
      ? "You already saved this post - showing the existing job."
      : capture.reason === "consent_required"
        ? "Saved. AI explanations need your consent first: Dashboard → Settings."
        : capture.reason === "daily_limit"
          ? "Saved. The daily AI limit is reached; rules checks still work."
          : "";
    if (capture.check) renderCheck(ui.result, capture.check, capture.dashboardUrl);
    if (capture.check?.status === "pending" || capture.check?.status === "running") {
      void pollCheck(capture);
    }
    await refresh();
  } catch (error) {
    ui.saveStatus.textContent = error instanceof Error ? error.message : "Could not save the job.";
  } finally {
    ui.saveButton.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// Auth + settings + init
// ---------------------------------------------------------------------------

ui.signIn.addEventListener("click", () => {
  if (!state) return;
  void chrome.tabs.create({
    url: `${state.apiBaseUrl}/extension-auth#ext=${chrome.runtime.id}`,
  });
});

ui.openDashboard.addEventListener("click", () => {
  if (!state) return;
  void chrome.tabs.create({ url: `${state.apiBaseUrl}/dashboard` });
});

ui.signOut.addEventListener("click", async () => {
  await sendMessage({ type: "SIGN_OUT" });
  await refresh();
});

ui.saveServer.addEventListener("click", async () => {
  const response = await sendMessage({
    type: "SET_API_BASE_URL",
    apiBaseUrl: ui.apiBase.value.trim(),
  });
  ui.settingsStatus.textContent = response.ok ? "Saved." : response.error;
  await refresh();
});

// Optional notifications: the permission is requested only from this click.
ui.notifyRisk.addEventListener("change", async () => {
  if (ui.notifyRisk.checked) {
    const granted = await chrome.permissions.request({ permissions: ["notifications"] });
    if (!granted) {
      ui.notifyRisk.checked = false;
      ui.settingsStatus.textContent = "Notification permission was not granted.";
      return;
    }
    await setNotificationsEnabled(true);
    ui.settingsStatus.textContent = "Risk-upgrade notifications are on.";
  } else {
    await setNotificationsEnabled(false);
    ui.settingsStatus.textContent = "Risk-upgrade notifications are off.";
  }
});

void refresh();
