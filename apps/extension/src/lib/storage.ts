/**
 * Typed chrome.storage access. Session tokens live in local storage only
 * (plan 6.4: never store passwords).
 */

import { DEFAULT_API_BASE_URL } from "../config.ts";
import type { RecentCapture, RemoteConfig, SessionInfo } from "./messages.ts";

interface LocalState {
  session: SessionInfo | null;
  recentCaptures: RecentCapture[];
  apiBaseUrl: string;
  remoteConfig: RemoteConfig | null;
}

const LOCAL_DEFAULTS: LocalState = {
  session: null,
  recentCaptures: [],
  apiBaseUrl: DEFAULT_API_BASE_URL,
  remoteConfig: null,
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
