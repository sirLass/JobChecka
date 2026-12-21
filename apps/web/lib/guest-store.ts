/**
 * Guest jobs live only in this browser (PRD 5.8): localStorage, max 5,
 * never sent to the server except when the user asks for a check or imports
 * them after signing in. Storage is injected so the logic is unit-testable
 * without a browser and safe during SSR.
 */

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const GUEST_STORAGE_KEY = "jobsafe:guest-jobs:v1";
export const GUEST_MAX_JOBS = 5;

export interface GuestJob {
  id: string;
  title?: string;
  company?: string;
  description: string;
  sourceUrl?: string;
  postedAt?: string;
  expiresAt?: string;
  savedAt: string;
  riskLevel: string;
}

function isGuestJob(value: unknown): value is GuestJob {
  if (typeof value !== "object" || value === null) return false;
  const job = value as GuestJob;
  return typeof job.id === "string" && typeof job.description === "string";
}

export function loadGuestJobs(storage: StorageLike): GuestJob[] {
  try {
    const raw = storage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isGuestJob).slice(0, GUEST_MAX_JOBS);
  } catch {
    return [];
  }
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `guest-${Date.now()}-${Math.random()}`;
}

export function saveGuestJob(
  storage: StorageLike,
  job: Omit<GuestJob, "id" | "savedAt"> & { id?: string },
  now = new Date(),
): { ok: boolean; error?: string; jobs: GuestJob[] } {
  const jobs = loadGuestJobs(storage);
  const isNew = !job.id || !jobs.some((existing) => existing.id === job.id);
  if (isNew && jobs.length >= GUEST_MAX_JOBS) {
    return {
      ok: false,
      error: `This browser holds ${GUEST_MAX_JOBS} guest jobs. Delete one or sign in to save more.`,
      jobs,
    };
  }
  const entry: GuestJob = { ...job, id: job.id ?? newId(), savedAt: now.toISOString() };
  const next = [entry, ...jobs.filter((existing) => existing.id !== entry.id)].slice(
    0,
    GUEST_MAX_JOBS,
  );
  storage.setItem(GUEST_STORAGE_KEY, JSON.stringify(next));
  return { ok: true, jobs: next };
}

export function removeGuestJob(storage: StorageLike, id: string): GuestJob[] {
  const next = loadGuestJobs(storage).filter((job) => job.id !== id);
  storage.setItem(GUEST_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function clearGuestJobs(storage: StorageLike): void {
  storage.removeItem(GUEST_STORAGE_KEY);
}
