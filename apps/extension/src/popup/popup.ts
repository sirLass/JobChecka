/**
 * Popup: sign-in state, recent captures, quick paste, and settings.
 * Plain DOM + textContent only; no captured text is ever rendered as HTML.
 */

import { WEB_PATHS } from "../config.ts";
import { sendMessage, type CaptureResult, type PopupState } from "../lib/messages.ts";

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id} in popup.html`);
  return el as T;
}

const authLine = byId<HTMLParagraphElement>("auth-line");
const signInButton = byId<HTMLButtonElement>("sign-in");
const signOutButton = byId<HTMLButtonElement>("sign-out");
const openDashboardButton = byId<HTMLButtonElement>("open-dashboard");
const recentList = byId<HTMLUListElement>("recent-list");
const recentEmpty = byId<HTMLParagraphElement>("recent-empty");
const pasteText = byId<HTMLTextAreaElement>("paste-text");
const pasteUrl = byId<HTMLInputElement>("paste-url");
const pasteSubmit = byId<HTMLButtonElement>("paste-submit");
const pasteStatus = byId<HTMLParagraphElement>("paste-status");
const autoCheck = byId<HTMLInputElement>("auto-check");
const apiBase = byId<HTMLInputElement>("api-base");
const saveServer = byId<HTMLButtonElement>("save-server");
const settingsStatus = byId<HTMLParagraphElement>("settings-status");

let state: PopupState | null = null;

const RISK_TEXT: Record<string, string> = {
  high_risk: "Warning signs found",
  caution: "Some warning signs",
  low_signals: "No red flags found",
};

function render(next: PopupState): void {
  state = next;
  authLine.textContent = next.signedIn
    ? `Signed in${next.email ? ` as ${next.email}` : ""}.`
    : "Not signed in. Sign in to capture jobs.";
  signInButton.hidden = next.signedIn;
  signOutButton.hidden = !next.signedIn;
  autoCheck.checked = next.autoCheck;
  if (document.activeElement !== apiBase) apiBase.value = next.apiBaseUrl;

  recentList.replaceChildren();
  recentEmpty.hidden = next.recent.length > 0;
  for (const capture of next.recent) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = `${next.apiBaseUrl}${WEB_PATHS.dashboard}/jobs/${capture.jobId}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = capture.title || "Untitled job";

    const meta = document.createElement("div");
    meta.className = "meta";
    if (capture.riskLevel) {
      const risk = document.createElement("span");
      risk.className = `risk ${capture.riskLevel}`;
      risk.textContent = RISK_TEXT[capture.riskLevel] ?? capture.riskLevel;
      meta.append(risk);
    }
    const source = document.createElement("span");
    source.textContent = capture.source;
    meta.append(source);

    link.append(title, meta);
    item.append(link);
    recentList.append(item);
  }
}

async function refresh(): Promise<void> {
  const response = await sendMessage<PopupState>({ type: "GET_STATE" });
  if (response.ok) render(response.data);
  else authLine.textContent = response.error;
}

signInButton.addEventListener("click", () => {
  if (!state) return;
  const url = `${state.apiBaseUrl}${WEB_PATHS.extensionAuth}#ext=${chrome.runtime.id}`;
  void chrome.tabs.create({ url });
});

openDashboardButton.addEventListener("click", () => {
  if (!state) return;
  void chrome.tabs.create({ url: `${state.apiBaseUrl}${WEB_PATHS.dashboard}` });
});

signOutButton.addEventListener("click", async () => {
  await sendMessage({ type: "SIGN_OUT" });
  await refresh();
});

pasteSubmit.addEventListener("click", async () => {
  const description = pasteText.value.trim();
  if (!description) {
    pasteStatus.textContent = "Paste the post text first.";
    return;
  }
  pasteSubmit.disabled = true;
  pasteStatus.textContent = "Saving…";
  const response = await sendMessage<CaptureResult>({
    type: "CAPTURE_PASTE",
    description,
    sourceUrl: pasteUrl.value.trim() || undefined,
  });
  pasteSubmit.disabled = false;
  if (response.ok) {
    pasteStatus.textContent = "Saved to your dashboard.";
    pasteText.value = "";
    pasteUrl.value = "";
    await refresh();
  } else {
    pasteStatus.textContent = response.error;
  }
});

autoCheck.addEventListener("change", async () => {
  await sendMessage({ type: "SET_AUTO_CHECK", enabled: autoCheck.checked });
});

saveServer.addEventListener("click", async () => {
  const response = await sendMessage({
    type: "SET_API_BASE_URL",
    apiBaseUrl: apiBase.value.trim(),
  });
  settingsStatus.textContent = response.ok ? "Saved." : response.error;
  await refresh();
});

void refresh();
