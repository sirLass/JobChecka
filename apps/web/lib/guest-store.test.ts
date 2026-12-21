import { describe, expect, it } from "vitest";
import {
  clearGuestJobs,
  GUEST_MAX_JOBS,
  GUEST_STORAGE_KEY,
  loadGuestJobs,
  removeGuestJob,
  saveGuestJob,
  type StorageLike,
} from "./guest-store.ts";

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const base = { description: "Hiring cleaners", riskLevel: "caution" };

describe("guest store", () => {
  it("saves, reloads, and caps at five jobs", () => {
    const storage = fakeStorage();
    for (let i = 0; i < GUEST_MAX_JOBS; i++) {
      const result = saveGuestJob(storage, { ...base, title: `Job ${i}` });
      expect(result.ok).toBe(true);
    }
    expect(loadGuestJobs(storage)).toHaveLength(GUEST_MAX_JOBS);

    const overflow = saveGuestJob(storage, { ...base, title: "Sixth" });
    expect(overflow.ok).toBe(false);
    expect(overflow.error).toContain(String(GUEST_MAX_JOBS));
    expect(loadGuestJobs(storage)).toHaveLength(GUEST_MAX_JOBS);
  });

  it("updates an existing job without consuming a slot", () => {
    const storage = fakeStorage();
    const first = saveGuestJob(storage, { ...base, title: "A" });
    const id = first.jobs[0]?.id;
    for (let i = 1; i < GUEST_MAX_JOBS; i++) saveGuestJob(storage, { ...base, title: `B${i}` });

    const updated = saveGuestJob(storage, { ...base, id, title: "A updated" });
    expect(updated.ok).toBe(true);
    expect(loadGuestJobs(storage)).toHaveLength(GUEST_MAX_JOBS);
    expect(loadGuestJobs(storage).find((job) => job.id === id)?.title).toBe("A updated");
  });

  it("removes and clears", () => {
    const storage = fakeStorage();
    const { jobs } = saveGuestJob(storage, { ...base });
    removeGuestJob(storage, jobs[0]!.id);
    expect(loadGuestJobs(storage)).toHaveLength(0);

    saveGuestJob(storage, { ...base });
    clearGuestJobs(storage);
    expect(storage.data.has(GUEST_STORAGE_KEY)).toBe(false);
  });

  it("tolerates corrupt storage", () => {
    const storage = fakeStorage();
    storage.setItem(GUEST_STORAGE_KEY, "{not json");
    expect(loadGuestJobs(storage)).toEqual([]);
    storage.setItem(
      GUEST_STORAGE_KEY,
      JSON.stringify([{ nope: true }, { id: "x", description: "ok" }]),
    );
    expect(loadGuestJobs(storage)).toHaveLength(1);
  });
});
