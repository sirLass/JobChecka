"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface EditableJob {
  id: string;
  title: string | null;
  company_name: string | null;
  location: string | null;
  work_type: string | null;
  salary_text: string | null;
  source_url: string | null;
  contact_text: string | null;
  posted_at: string | null;
  expires_at: string | null;
}

const FIELDS = [
  { key: "title", label: "Job title", max: 200 },
  { key: "company_name", label: "Company", max: 200 },
  { key: "location", label: "Location", max: 200 },
  { key: "work_type", label: "Work type", max: 100 },
  { key: "salary_text", label: "Salary text", max: 200 },
  { key: "source_url", label: "Job URL", max: 2000 },
] as const;

const DATE_FIELDS = [
  { key: "posted_at", label: "Posted date" },
  { key: "expires_at", label: "Expiration date" },
] as const;

/**
 * "Edit fields" action on the job detail page (PRD 5.3): correct anything the
 * paste/OCR/extraction got wrong. The post text itself is intentionally not
 * editable here - it is the snapshot the check ran on.
 */
export function JobEditForm({ job }: { job: EditableJob }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>(() => ({
    title: job.title ?? "",
    company_name: job.company_name ?? "",
    location: job.location ?? "",
    work_type: job.work_type ?? "",
    salary_text: job.salary_text ?? "",
    source_url: job.source_url ?? "",
    contact_text: job.contact_text ?? "",
    posted_at: job.posted_at ?? "",
    expires_at: job.expires_at ?? "",
  }));

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const body: Record<string, string | null> = {};
      for (const [key, value] of Object.entries(values)) {
        // Dates are nullable: an empty date input clears the field.
        body[key] =
          key === "posted_at" || key === "expires_at" ? value.trim() || null : value.trim();
      }

      const res = await fetch(`/api/jobs/${job.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        setMessage("Saved.");
        setOpen(false);
        router.refresh();
      } else {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
          details?: { message: string }[];
        } | null;
        setMessage(
          data?.details?.map((d) => d.message).join("; ") ?? data?.error ?? "Could not save.",
        );
      }
    } catch {
      setMessage("Network problem. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="mt-4 flex items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          Edit details
        </Button>
        {message ? (
          <span className="text-xs text-zinc-600" role="status">
            {message}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <form onSubmit={save} className="mt-4 flex flex-col gap-3 border-t border-zinc-200 pt-4">
      <p className="text-sm font-medium text-zinc-700">Edit job details</p>
      {FIELDS.map((field) => (
        <div key={field.key}>
          <Label htmlFor={`edit-${field.key}`}>{field.label}</Label>
          <Input
            id={`edit-${field.key}`}
            value={values[field.key] ?? ""}
            maxLength={field.max}
            onChange={(event) =>
              setValues((prev) => ({ ...prev, [field.key]: event.target.value }))
            }
            className="mt-1"
          />
        </div>
      ))}
      <div className="grid gap-3 sm:grid-cols-2">
        {DATE_FIELDS.map((field) => (
          <div key={field.key}>
            <Label htmlFor={`edit-${field.key}`}>{field.label}</Label>
            <Input
              id={`edit-${field.key}`}
              type="date"
              value={values[field.key] ?? ""}
              onChange={(event) =>
                setValues((prev) => ({ ...prev, [field.key]: event.target.value }))
              }
              className="mt-1"
            />
          </div>
        ))}
      </div>
      <div>
        <Label htmlFor="edit-contact_text">Contact details in post</Label>
        <Textarea
          id="edit-contact_text"
          rows={2}
          maxLength={4000}
          value={values.contact_text ?? ""}
          onChange={(event) => setValues((prev) => ({ ...prev, contact_text: event.target.value }))}
          className="mt-1"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "Saving…" : "Save details"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      {message ? (
        <p className="text-sm text-zinc-700" role="status">
          {message}
        </p>
      ) : null}
    </form>
  );
}
