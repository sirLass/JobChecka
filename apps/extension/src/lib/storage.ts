/**
 * Typed chrome.storage access. Session tokens live in local storage only
 * (plan 6.4: never store passwords).
 */

import { DEFAULT_API_BASE_URL } from "../config.ts";
import type { RecentCapture, RemoteConfig, SessionInfo } from "./messages.ts";

/** A saved check whose AI result is still being polled in the background. */
export interface PendingCheck {
  jobId: string;
  /** Risk level at save time (rules), to detect an upgrade later. */
  riskAtSave: string;
  /** Epoch ms; entries older than the tracker window are dropped. */
  createdAt: number;
}

interface LocalState {
  session: SessionInfo | null;
  recentCaptures: RecentCapture[];
  apiBaseUrl: string;
  remoteConfig: RemoteConfig | null;
  pendingChecks: PendingCheck[];
}

const LOCAL_DEFAULTS: LocalState = {
  session: null,
  recentCaptures: [],
  apiBaseUrl: DEFAULT_API_BASE_URL,
  remoteConfig: null,
  pendingChecks: [],
};

export async function getLocal<K extends keyof LocalState>(key: K): Promise<LocalState[K]> {
  const stored = await chrome.storage.local.get(key);
  const value = stored[key];
  return (value === undefined ? LOCAL_DEFAULTS[key] : value) as LocalState[K];
}

export async function setLocal<K extends keyof LocalState>(
  key: K,
  value: LocalState[K],
): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

/** Risk-upgrade alerts opt-in (sync so it follows the user across profiles). */
export async function getNotificationsEnabled(): Promise<boolean> {
  const stored = await chrome.storage.sync.get("notifyRisk");
  return stored.notifyRisk === true;
}

export async function setNotificationsEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.sync.set({ notifyRisk: enabled });
}
