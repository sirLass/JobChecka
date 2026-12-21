/**
 * Background service worker (Manifest V3).
 *
 * Responsibilities:
 * - own the Supabase session handed over by the web app (refresh when near expiry)
 * - call the JobSafe API with a Bearer token on behalf of content script / popup
 * - remember recent captures for the popup
 * - cache adapter kill-switch config
 * - reflect check risk levels on the toolbar badge
 *
 * Chrome may stop this worker at any time, so no check state is kept in memory:
 * pending checks are polled by the page that started them, and everything the
 * popup needs is in chrome.storage.
 */

import {
  ADAPTER_CONFIG_TTL_MS,
  API_PATHS,
  MAX_RECENT_CAPTURES,
  SESSION_REFRESH_MARGIN_MS,
  WEB_PATHS,
} from "../config.ts";
import {
  type AdapterConfig,
  type CapturePayload,
  type CaptureResult,
  type CheckSummary,
  type ExternalMessage,
  type PopupState,
  type RecentCapture,
  type RequestMessage,
  type Response,
  type SessionInfo,
} from "../lib/messages.ts";
import { getAutoCheck, getLocal, setAutoCheck, setLocal } from "../lib/storage.ts";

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
  const config = await getAdapterConfig(false);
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

function toRecentCapture(
  payload: CapturePayload,
  jobId: string,
  check: CheckSummary | null,
): RecentCapture {
  return {
    jobId,
    title: payload.title,
    company: payload.company_name,
    riskLevel: check?.risk_level,
    status: check?.status,
    source: payload.source_platform,
    capturedAt: new Date().toISOString(),
  };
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
}

async function captureJob(payload: CapturePayload): Promise<CaptureResult> {
  const data = await apiFetch<JobsCreateResponse>(API_PATHS.jobs, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const jobId = data.job?.id;
  if (!jobId) throw new Error("The server did not return a saved job.");
  const check = data.check ?? null;
  await saveRecent(toRecentCapture(payload, jobId, check));
  await reflectBadge(check?.risk_level);
  const baseUrl = await getLocal("apiBaseUrl");
  return {
    jobId,
    check,
    status: data.status ?? check?.status ?? "saved",
    dashboardUrl: `${baseUrl}${WEB_PATHS.dashboard}/jobs/${jobId}`,
  };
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
// Adapter config (remote kill switch)
// ---------------------------------------------------------------------------

const DEFAULT_ADAPTERS: Record<string, boolean> = { jobstreet: true, indeed: true };

async function getAdapterConfig(force: boolean): Promise<AdapterConfig> {
  const cached = await getLocal("adapterConfig");
  if (!force && cached && Date.now() - (cached.fetchedAt ?? 0) < ADAPTER_CONFIG_TTL_MS) {
    return cached;
  }
  try {
    const baseUrl = await getLocal("apiBaseUrl");
    const res = await fetch(`${baseUrl}${API_PATHS.extensionConfig}`);
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as Omit<AdapterConfig, "fetchedAt">;
    const config: AdapterConfig = {
      adapters: { ...DEFAULT_ADAPTERS, ...(data.adapters ?? {}) },
      supabaseUrl: data.supabaseUrl,
      supabaseAnonKey: data.supabaseAnonKey,
      fetchedAt: Date.now(),
    };
    await setLocal("adapterConfig", config);
    return config;
  } catch {
    return cached ?? { adapters: DEFAULT_ADAPTERS };
  }
}

// ---------------------------------------------------------------------------
// Badge
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Message routing
// ---------------------------------------------------------------------------

async function getPopupState(): Promise<PopupState> {
  const [session, apiBaseUrl, recent, autoCheck] = await Promise.all([
    getLocal("session"),
    getLocal("apiBaseUrl"),
    getLocal("recentCaptures"),
    getAutoCheck(),
  ]);
  return {
    signedIn: Boolean(session),
    email: session?.email,
    apiBaseUrl,
    autoCheck,
    recent,
  };
}

async function handleMessage(message: RequestMessage): Promise<Response> {
  switch (message.type) {
    case "CAPTURE_JOB": {
      const result = await captureJob(message.capture);
      return { ok: true, data: result };
    }
    case "CAPTURE_PASTE": {
      const result = await captureJob({
        source_platform: "manual",
        source_url: message.sourceUrl,
        description: message.description,
      });
      return { ok: true, data: result };
    }
    case "POLL_CHECK": {
      const check = await pollCheck(message.jobId);
      return { ok: true, data: check };
    }
    case "GET_STATE": {
      return { ok: true, data: await getPopupState() };
    }
    case "SIGN_OUT": {
      await setLocal("session", null);
      await reflectBadge();
      return { ok: true, data: null };
    }
    case "GET_ADAPTER_CONFIG": {
      return { ok: true, data: await getAdapterConfig(message.force === true) };
    }
    case "SET_API_BASE_URL": {
      const url = message.apiBaseUrl.replace(/\/+$/, "");
      if (!/^https?:\/\//.test(url)) return { ok: false, error: "Use an http(s) URL." };
      await setLocal("apiBaseUrl", url);
      await setLocal("adapterConfig", null);
      return { ok: true, data: url };
    }
    case "SET_AUTO_CHECK": {
      await setAutoCheck(message.enabled);
      return { ok: true, data: message.enabled };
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
    .then(() => getAdapterConfig(true))
    .then(() => sendResponse({ ok: true, data: { email: session.email } } satisfies Response))
    .catch(() =>
      sendResponse({ ok: false, error: "Could not store the session." } satisfies Response),
    );
  return true;
});

// Refresh adapter config on browser start so kill switches are current.
chrome.runtime.onStartup.addListener(() => {
  void getAdapterConfig(true);
});
