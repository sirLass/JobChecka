/**
 * Adapter registry: pick the adapter for the current URL. Manifest matches
 * already limit where content scripts run, but the picker keeps the logic in
 * one place for tests and future sites.
 */

import { indeedAdapter } from "./indeed.ts";
import { jobstreetAdapter } from "./jobstreet.ts";
import type { JobAdapter } from "./types.ts";

export const ADAPTERS: JobAdapter[] = [jobstreetAdapter, indeedAdapter];

export function pickAdapter(url: URL): JobAdapter | null {
  return ADAPTERS.find((adapter) => adapter.matches(url)) ?? null;
}

export type { CapturedFields, JobAdapter } from "./types.ts";
