"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { APPLICATION_STATUSES } from "@jobsafe/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface ExtractedFields {
  title?: string;
  company_name?: string;
  applied_at?: string;
}

/**
 * "Add a past application": paste the confirmation email, optionally extract
 * title/company/date with AI (validated server-side), review, then save.
 */
export function PastApplicationForm() {
  const router = useRouter();
  const [emailText, setEmailText] = useState("");
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [appliedAt, setAppliedAt] = useState("");
  const [status, setStatus] = useState("applied");
  const [busy, setBusy] = useState<"extract" | "save" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function extract() {
    if (!emailText.trim()) {
      setMessage("Paste the confirmation email first.");
      return;
    }
    setBusy("extract");
    setMessage(null);
    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: emailText, kind: "application_email" }),
      });
      const data = (await res.json().catch(() => null)) as {
        fields?: ExtractedFields;
        ai?: boolean;
        error?: string;
      } | null;
      if (!res.ok) {
        setMessage(data?.error ?? "Could not read the email.");
        return;
      }
      const fields = data?.fields ?? {};
      if (fields.title) setTitle(fields.title);
      if (fields.company_name) setCompany(fields.company_name);
      if (fields.applied_at) setAppliedAt(fields.applied_at);
      setMessage(
        data?.ai
          ? "Details filled from the email - review and correct them."
          : "AI is not configured, so nothing was extracted. Fill in the details yourself.",
      );
    } catch {
      setMessage("Network problem. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!emailText.trim()) {
      setMessage("Paste the confirmation email first.");
      return;
    }
    setBusy("save");
    setMessage(null);
    try {
      const res = await fetch("/api/applications/past", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email_text: emailText,
          title: title.trim() || undefined,
          company_name: company.trim() || undefined,
          applied_at: appliedAt ? `${appliedAt}T00:00:00.000Z` : undefined,
          status,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        job?: { id: string };
        duplicate?: boolean;
        error?: string;
      } | null;
      if (res.ok && data?.job?.id) {
        router.push(`/dashboard/jobs/${data.job.id}`);
        router.refresh();
        return;
      }
      setMessage(data?.error ?? "Could not save the application.");
    } catch {
      setMessage("Network problem. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4" noValidate>
      <div>
        <Label htmlFor="email-text">Confirmation email</Label>
        <Textarea
          id="email-text"
          rows={7}
          value={emailText}
          onChange={(event) => setEmailText(event.target.value)}
          placeholder="Paste the application confirmation email here…"
          className="mt-1"
        />
      </div>

      <div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void extract()}
          disabled={busy !== null}
        >
          {busy === "extract" ? "Reading…" : "Extract details"}
        </Button>
      </div>

      <div>
        <Label htmlFor="past-title">Job title</Label>
        <Input
          id="past-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={200}
          className="mt-1"
        />
      </div>
      <div>
        <Label htmlFor="past-company">Company</Label>
        <Input
          id="past-company"
          value={company}
          onChange={(event) => setCompany(event.target.value)}
          maxLength={200}
          className="mt-1"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="past-date">Applied on</Label>
          <Input
            id="past-date"
            type="date"
            value={appliedAt}
            onChange={(event) => setAppliedAt(event.target.value)}
            className="mt-1"
          />
        </div>
        <div>
          <Label htmlFor="past-status">Status</Label>
          <Select
            id="past-status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="mt-1"
          >
            {APPLICATION_STATUSES.map((value) => (
              <option key={value} value={value}>
                {value[0]?.toUpperCase() + value.slice(1)}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div>
        <Button type="submit" disabled={busy !== null}>
          {busy === "save" ? "Saving…" : "Save application"}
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
