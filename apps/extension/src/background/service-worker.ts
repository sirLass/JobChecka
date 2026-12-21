/**
 * Background service worker (Manifest V3, PRD v0.2).
 *
 * Responsibilities:
 * - own the Supabase session handed over by the web app (refresh near expiry)
 * - call the JobSafe API with a Bearer token for the side panel
 * - remember recent captures, cache the small public server config
 * - open the side panel on toolbar click
 * - reflect check risk levels on the toolbar badge
 *
 * Chrome may stop this worker at any time: no check state is kept in memory,
 * everything the side panel needs is in chrome.storage.
 */

import {
  API_PATHS,
  MAX_RECENT_CAPTURES,
  REMOTE_CONFIG_TTL_MS,
  SESSION_REFRESH_MARGIN_MS,
  WEB_PATHS,
} from "../config.ts";
import {
  type CapturePayload,
  type CaptureResult,
  type CheckSummary,
  type ExternalMessage,
  type ExtractedFields,
  type RecentCapture,
  type RemoteConfig,
  type RequestMessage,
  type Response,
  type SessionInfo,
  type SidePanelState,
} from "../lib/messages.ts";
import { getLocal, getNotificationsEnabled, setLocal, type PendingCheck } from "../lib/storage.ts";
import { isRiskUpgrade } from "../lib/risk.ts";

// ---------------------------------------------------------------------------
// Session handling
// ---------------------------------------------------------------------------

interface RefreshResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: { email?: string };
}

async function refreshSession(session: SessionInfo): Promise<SessionInfo | null> {
  const config = await getRemoteConfig(false);
  if (!config.supabaseUrl || !config.supabaseAnonKey || !session.refresh_token) return null;

  try {
    const res = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: config.supabaseAnonKey },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as RefreshResponse;
    if (!data.access_token) return null;
    const next: SessionInfo = {
      access_token: data.access_token,
      refresh_token: data.refresh_token ?? session.refresh_token,
      expires_at: Date.now() + (data.expires_in ?? 3600) * 1000,
      email: data.user?.email ?? session.email,
    };
    await setLocal("session", next);
    return next;
  } catch {
    return null;
  }
}

async function ensureSession(): Promise<SessionInfo | null> {
  const session = await getLocal("session");
  if (!session) return null;
  if (session.expires_at - Date.now() > SESSION_REFRESH_MARGIN_MS) return session;
  return (await refreshSession(session)) ?? session;
}

// ---------------------------------------------------------------------------
// API calls
// ---------------------------------------------------------------------------

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const baseUrl = await getLocal("apiBaseUrl");
  const session = await ensureSession();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (session) headers.Authorization = `Bearer ${session.access_token}`;

  const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Non-JSON error body: keep the generic message.
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

async function saveRecent(capture: RecentCapture): Promise<void> {
  const recent = await getLocal("recentCaptures");
  const next = [capture, ...recent.filter((r) => r.jobId !== capture.jobId)].slice(
    0,
    MAX_RECENT_CAPTURES,
  );
  await setLocal("recentCaptures", next);
}

interface JobsCreateResponse {
  job?: { id?: string };
  check?: CheckSummary | null;
  status?: string;
  reason?: string | null;
}

async function saveJob(payload: CapturePayload): Promise<CaptureResult> {
  const data = await apiFetch<JobsCreateResponse>(API_PATHS.jobs, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const jobId = data.job?.id;
  if (!jobId) throw new Error("The server did not return a saved job.");
  const check = data.check ?? null;
  await saveRecent({
    jobId,
    title: payload.title,
    company: payload.company_name,
    riskLevel: check?.risk_level,
    status: check?.status,
    source: payload.source_platform,
    capturedAt: new Date().toISOString(),
  });
  await reflectBadge(check?.risk_level);
  // Keep polling even if the side panel closes: badge + optional notification.
  if (check?.status === "pending" || check?.status === "running") {
    await trackPendingCheck(jobId, check.risk_level ?? "low_signals");
  }
  const baseUrl = await getLocal("apiBaseUrl");
  return {
    jobId,
    check,
    status: data.status ?? check?.status ?? "saved",
    dashboardUrl: `${baseUrl}${WEB_PATHS.dashboard}/jobs/${jobId}`,
    duplicate: data.status === "duplicate",
    reason: data.reason ?? undefined,
  };
}

async function extractFields(description: string): Promise<ExtractedFields> {
  const data = await apiFetch<{ fields?: ExtractedFields; ai?: boolean }>(API_PATHS.extract, {
    method: "POST",
    body: JSON.stringify({ description }),
  });
  return data.fields ?? {};
}

interface CheckResponse {
  check?: CheckSummary | null;
}

async function pollCheck(jobId: string): Promise<CheckSummary | null> {
  const data = await apiFetch<CheckResponse>(API_PATHS.jobCheck(jobId));
  const check = data.check ?? null;
  if (check?.status === "done" || check?.status === "failed") {
    await reflectBadge(check.risk_level);
  }
  return check;
}

// ---------------------------------------------------------------------------
// Public server config (Supabase URL / anon key for session refresh)
// ---------------------------------------------------------------------------

async function getRemoteConfig(force: boolean): Promise<RemoteConfig> {
  const cached = await getLocal("remoteConfig");
  if (!force && cached && Date.now() - (cached.fetchedAt ?? 0) < REMOTE_CONFIG_TTL_MS) {
    return cached;
  }
  try {
    const baseUrl = await getLocal("apiBaseUrl");
    const res = await fetch(`${baseUrl}${API_PATHS.extensionConfig}`);
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as Omit<RemoteConfig, "fetchedAt">;
    const config: RemoteConfig = { ...data, fetchedAt: Date.now() };
    await setLocal("remoteConfig", config);
    return config;
  } catch {
    return cached ?? {};
  }
}

// ---------------------------------------------------------------------------
// Badge + side panel
// ---------------------------------------------------------------------------

const POLL_ALARM = "jobsafe-poll-checks";
/** Stop tracking a check after this long (it is visible in the dashboard anyway). */
const PENDING_MAX_AGE_MS = 30 * 60 * 1000;
const PENDING_MAX = 5;

async function trackPendingCheck(jobId: string, riskAtSave: string): Promise<void> {
  const pending = await getLocal("pendingChecks");
  const next: PendingCheck[] = [
    ...pending.filter((item) => item.jobId !== jobId),
    { jobId, riskAtSave, createdAt: Date.now() },
  ].slice(-PENDING_MAX);
  await setLocal("pendingChecks", next);
  await chrome.alarms.create(POLL_ALARM, { periodInMinutes: 1 });
}

async function updateRecentRisk(jobId: string, riskLevel?: string, status?: string): Promise<void> {
  const recent = await getLocal("recentCaptures");
  await setLocal(
    "recentCaptures",
    recent.map((item) =>
      item.jobId === jobId
        ? {
            ...item,
            riskLevel: riskLevel ?? item.riskLevel,
            status: status ?? item.status,
          }
        : item,
    ),
  );
}

/** Generic wording only: no company, post text, or links in the notification. */
async function showRiskNotification(jobId: string, riskLevel?: string): Promise<void> {
  if (!(await getNotificationsEnabled())) return;
  const granted = await chrome.permissions.contains({ permissions: ["notifications"] });
  if (!granted) return;
  await chrome.notifications.create(`risk-${jobId}-${Date.now()}`, {
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
    title: "JobSafe Tracker",
    message:
      riskLevel === "high_risk"
        ? "A check found strong warning signs. Open your dashboard for details."
        : "A check found more warning signs. Open your dashboard for details.",
    priority: 1,
  });
}

async function pollPendingChecks(): Promise<void> {
  const pending = await getLocal("pendingChecks");
  const now = Date.now();
  const keep: PendingCheck[] = [];

  for (const item of pending.slice(-PENDING_MAX)) {
    if (now - item.createdAt > PENDING_MAX_AGE_MS) continue;
    try {
      const check = await pollCheck(item.jobId);
      if (!check || check.status === "pending" || check.status === "running") {
        keep.push(item);
        continue;
      }
      await updateRecentRisk(item.jobId, check.risk_level, check.status);
      if (isRiskUpgrade(item.riskAtSave, check.risk_level)) {
        await showRiskNotification(item.jobId, check.risk_level);
      }
    } catch {
      keep.push(item); // transient API failure: retry on the next alarm
    }
  }

  await setLocal("pendingChecks", keep);
  if (keep.length === 0) await chrome.alarms.clear(POLL_ALARM);
}

async function reflectBadge(riskLevel?: string): Promise<void> {
  const style =
    riskLevel === "high_risk"
      ? { text: "!", color: "#dc2626" }
      : riskLevel === "caution"
        ? { text: "?", color: "#d97706" }
        : { text: "", color: "#059669" };
  await chrome.action.setBadgeText({ text: style.text });
  if (style.text) await chrome.action.setBadgeBackgroundColor({ color: style.color });
}

async function openSidePanelOnActionClick(): Promise<void> {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch {
    // Older Chrome builds: the action simply does nothing instead of crashing.
  }
}

// ---------------------------------------------------------------------------
// Message routing
// ---------------------------------------------------------------------------

async function getSidePanelState(): Promise<SidePanelState> {
  const [session, apiBaseUrl, recent] = await Promise.all([
    getLocal("session"),
    getLocal("apiBaseUrl"),
    getLocal("recentCaptures"),
  ]);
  return {
    signedIn: Boolean(session),
    email: session?.email,
    apiBaseUrl,
    recent,
  };
}

async function handleMessage(message: RequestMessage): Promise<Response> {
  switch (message.type) {
    case "SAVE_JOB":
      return { ok: true, data: await saveJob(message.payload) };
    case "EXTRACT_FIELDS":
      return { ok: true, data: await extractFields(message.description) };
    case "POLL_CHECK":
      return { ok: true, data: await pollCheck(message.jobId) };
    case "GET_STATE":
      return { ok: true, data: await getSidePanelState() };
    case "SIGN_OUT":
      await setLocal("session", null);
      await reflectBadge();
      return { ok: true, data: null };
    case "SET_API_BASE_URL": {
      const url = message.apiBaseUrl.replace(/\/+$/, "");
      if (!/^https?:\/\//.test(url)) return { ok: false, error: "Use an http(s) URL." };
      await setLocal("apiBaseUrl", url);
      await setLocal("remoteConfig", null);
      return { ok: true, data: url };
    }
    default:
      return { ok: false, error: "Unknown request." };
  }
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  handleMessage(message as RequestMessage)
    .then(sendResponse)
    .catch((error: unknown) => {
      const text = error instanceof Error ? error.message : "Something went wrong.";
      sendResponse({ ok: false, error: text } satisfies Response);
    });
  return true; // async response
});

// Session handoff from the web app (externally_connectable origins only).
chrome.runtime.onMessageExternal.addListener((message: unknown, _sender, sendResponse) => {
  const external = message as ExternalMessage;
  if (external?.type !== "AUTH_SESSION" || !external.session?.access_token) {
    sendResponse({ ok: false, error: "Unknown message." } satisfies Response);
    return true;
  }
  const session: SessionInfo = {
    access_token: external.session.access_token,
    refresh_token: external.session.refresh_token,
    expires_at:
      typeof external.session.expires_at === "number" &&
      external.session.expires_at < 10_000_000_000
        ? external.session.expires_at * 1000 // Supabase reports seconds
        : external.session.expires_at,
    email: external.session.email,
  };
  setLocal("session", session)
    .then(() => getRemoteConfig(true))
    .then(() => sendResponse({ ok: true, data: { email: session.email } } satisfies Response))
    .catch(() =>
      sendResponse({ ok: false, error: "Could not store the session." } satisfies Response),
    );
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  void openSidePanelOnActionClick();
});

chrome.runtime.onStartup.addListener(() => {
  void openSidePanelOnActionClick();
  void getRemoteConfig(true);
  void getLocal("pendingChecks").then((pending) => {
    if (pending.length > 0) void chrome.alarms.create(POLL_ALARM, { periodInMinutes: 1 });
  });
});

// Background poll for finished checks while the side panel is closed:
// updates the badge and (if enabled) shows a generic risk-upgrade notification.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === POLL_ALARM) void pollPendingChecks();
});
