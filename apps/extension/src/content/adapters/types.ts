import type { CapturedJob } from "@jobsafe/shared";

/** Everything a page adapter can read, before hashing/timestamps are added. */
export type CapturedFields = Omit<CapturedJob, "content_hash" | "captured_at">;

/**
 * One adapter per supported site (plan 6.2). All methods are defensive:
 * extraction never throws on a changed layout, it just returns fewer fields.
 */
export interface JobAdapter {
  id: "jobstreet" | "indeed";
  label: string;
  /** Reported with every capture so breakages can be traced to a layout version. */
  version: string;
  matches(url: URL): boolean;
  isJobPage(doc: Document): boolean;
  extract(doc: Document): Partial<CapturedFields>;
}
