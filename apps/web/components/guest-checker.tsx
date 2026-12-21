"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  extractContacts,
  formatContacts,
  isLinkOnly,
  parseJobLink,
  splitLikelyPosts,
  type CheckResult,
} from "@jobsafe/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { recognizeScreenshots } from "@/lib/ocr";
import {
  clearGuestJobs,
  loadGuestJobs,
  removeGuestJob,
  saveGuestJob,
  type GuestJob,
} from "@/lib/guest-store";
import { runRules, type RuleHit } from "@/lib/scam/rules";
import { combineRisk } from "@/lib/scam/score";
import { buildVerificationLinks } from "@/lib/verification/links";

/**
 * Guest checker (PRD 5.8): rules run in this browser over the shared engine;
 * AI is optional, consented, and server-limited (3/day per IP). Up to five
 * results can be kept in this browser only - nothing is stored on the server.
 */

interface GuestApiResponse {
  rules?: { level?: string; hits?: RuleHit[] };
  fields?: Record<string, string | undefined>;
  ai?: { usedAi: boolean; result: CheckResult; remaining: number } | null;
  aiConfigured?: boolean;
  aiRemaining?: number | null;
  aiFailed?: boolean;
  error?: string;
}

const RISK_VIEW: Record<string, { label: string; box: string; badge: string }> = {
  high_risk: {
    label: "Warning signs found",
    box: "border-red-300 bg-red-50",
    badge: "bg-red-100 text-red-800",
  },
  caution: {
    label: "Some warning signs",
    box: "border-amber-300 bg-amber-50",
    badge: "bg-amber-100 text-amber-800",
  },
  low_signals: {
    label: "No red flags found",
    box: "border-emerald-300 bg-emerald-50",
    badge: "bg-emerald-100 text-emerald-800",
  },
};

const FIELD_INPUTS = {
  title: "Title",
  company_name: "Company",
  location: "Location",
  work_type: "Work type",
  salary_text: "Salary text",
  posted_at: "Posted date",
  expires_at: "Expiration date",
} as const;

type FieldKey = keyof typeof FIELD_INPUTS;

export function GuestChecker() {
  const [description, setDescription] = useState("");
  const [link, setLink] = useState("");
  const [fields, setFields] = useState<Record<FieldKey, string>>({
    title: "",
    company_name: "",
    location: "",
    work_type: "",
    salary_text: "",
    posted_at: "",
    expires_at: "",
  });
  const [images, setImages] = useState<File[]>([]);
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [aiConsent, setAiConsent] = useState(false);
  const [rules, setRules] = useState<{ level: string; hits: RuleHit[] } | null>(null);
  const [aiResult, setAiResult] = useState<CheckResult | null>(null);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [busy, setBusy] = useState<"ocr" | "check" | "ai" | "save" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [guestJobs, setGuestJobs] = useState<GuestJob[]>([]);

  useEffect(() => {
    setGuestJobs(loadGuestJobs(window.localStorage));
  }, []);

  const trimmed = description.trim();
  const linkInfo = link.trim() ? parseJobLink(link) : null;

  function addImages(files: File[]): void {
    const next = [...images, ...files].filter(
      (file) => file.type.startsWith("image/") && file.size <= 5 * 1024 * 1024,
    );
    setImages(next.slice(0, 5));
    if (next.length !== images.length + files.length) {
      setOcrStatus("Only up to 5 images of 5 MB or less are read.");
    }
  }

  async function runOcr(): Promise<void> {
    if (images.length === 0) return;
    setBusy("ocr");
    setOcrStatus("Starting OCR…");
    try {
      const text = await recognizeScreenshots(images, ({ label, ratio }) => {
        setOcrStatus(`${label} ${Math.round(ratio * 100)}%`);
      });
      if (text) {
        setDescription((prev) => [prev.trim(), text].filter(Boolean).join("\n\n"));
        setOcrStatus("Screenshots read. Review and correct the text before checking.");
        setImages([]);
      } else {
        setOcrStatus("No text found in the screenshots.");
      }
    } catch {
      setOcrStatus("OCR failed. Try a clearer screenshot or paste the text instead.");
    } finally {
      setBusy(null);
    }
  }

  function check(): void {
    setMessage(null);
    setAiResult(null);
    setAiNote(null);
    setCandidates([]);
    if (!trimmed) {
      setMessage("Paste the job post first.");
      return;
    }
    if (isLinkOnly(trimmed)) {
      setMessage("That's only a link. Copy the job post text and paste it here.");
      return;
    }
    const posts = splitLikelyPosts(trimmed);
    if (posts.length > 1) {
      setCandidates(posts);
      setMessage("Several posts found. Choose the one you want to check.");
      return;
    }
    const hits = runRules({
      title: fields.title || undefined,
      company: fields.company_name || undefined,
      description: trimmed,
      contact: formatContacts(extractContacts(trimmed)),
      salaryText: fields.salary_text || undefined,
      sourceUrl: linkInfo?.cleanUrl,
    });
    setRules({ level: combineRisk(hits), hits });
  }

  async function askAi(): Promise<void> {
    if (!rules) {
      setMessage("Run the check first.");
      return;
    }
    if (!aiConsent) {
      setMessage("Tick the consent box to use the AI explanation.");
      return;
    }
    setBusy("ai");
    setMessage(null);
    setAiNote(null);
    try {
      const res = await fetch("/api/guest/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: trimmed,
          title: fields.title || undefined,
          company_name: fields.company_name || undefined,
          location: fields.location || undefined,
          work_type: fields.work_type || undefined,
          salary_text: fields.salary_text || undefined,
          source_url: linkInfo?.cleanUrl,
          ai_consent: true,
        }),
      });
      const data = (await res.json().catch(() => null)) as GuestApiResponse | null;
      if (!res.ok) {
        setMessage(data?.error ?? "Could not run the AI explanation.");
        return;
      }
      if (data?.fields) {
        setFields((prev) => {
          const next = { ...prev };
          for (const key of Object.keys(FIELD_INPUTS) as FieldKey[]) {
            if (!next[key] && data.fields?.[key]) next[key] = data.fields[key] ?? "";
          }
          return next;
        });
      }
      if (data?.ai) {
        setAiResult(data.ai.result);
        setAiNote(`AI explanation ready · ${data.ai.remaining} of 3 guest AI checks left today`);
      } else if (data?.aiFailed) {
        setAiNote("The AI explanation failed; the rules result below still applies.");
      } else if (data?.aiRemaining === 0) {
        setAiNote("Guest AI limit reached (3/day). Sign in for 20 per day.");
      } else if (!data?.aiConfigured) {
        setAiNote("AI is not configured on this server; rules only.");
      }
    } catch {
      setMessage("Network problem. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  function save(): void {
    if (!rules) {
      setMessage("Run the check first.");
      return;
    }
    const result = saveGuestJob(window.localStorage, {
      title: fields.title || undefined,
      company: fields.company_name || undefined,
      description: trimmed,
      sourceUrl: linkInfo?.cleanUrl,
      postedAt: fields.posted_at || undefined,
      expiresAt: fields.expires_at || undefined,
      riskLevel: aiResult?.risk_level ?? rules.level,
    });
    if (!result.ok) {
      setMessage(result.error ?? "Could not save.");
      return;
    }
    setGuestJobs(result.jobs);
    setMessage("Saved in this browser. Clearing browser data deletes it.");
  }

  function openSaved(job: GuestJob): void {
    setDescription(job.description);
    setLink(job.sourceUrl ?? "");
    setFields((prev) => ({
      ...prev,
      title: job.title ?? "",
      company_name: job.company ?? "",
      posted_at: job.postedAt ?? "",
      expires_at: job.expiresAt ?? "",
    }));
    const hits = runRules({ title: job.title, company: job.company, description: job.description });
    setRules({ level: combineRisk(hits), hits });
    setAiResult(null);
    setAiNote(null);
    setMessage(null);
  }

  function deleteSaved(id: string): void {
    setGuestJobs(removeGuestJob(window.localStorage, id));
  }

  const verdict = rules ? (RISK_VIEW[rules.level] ?? RISK_VIEW.low_signals!) : null;
  const verification = buildVerificationLinks({
    companyName: fields.company_name || undefined,
    sourceUrl: linkInfo?.cleanUrl,
    description: trimmed,
  });

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
          <div>
            <Label htmlFor="guest-post">Job post text</Label>
            <Textarea
              id="guest-post"
              rows={8}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Paste the job post here…"
              className="mt-1"
            />
          </div>

          <div>
            <Label htmlFor="guest-link">Job link (optional, stored only)</Label>
            <Input
              id="guest-link"
              type="url"
              value={link}
              onChange={(event) => setLink(event.target.value)}
              placeholder="https://…"
              className="mt-1"
            />
            {link.trim() ? (
              <p className="mt-1 text-xs text-zinc-500">
                {linkInfo
                  ? `Detected: ${linkInfo.source}${linkInfo.jobId ? ` · job ${linkInfo.jobId}` : ""}. Tracking parameters are ignored.`
                  : "Not a valid link - it will be ignored."}
              </p>
            ) : null}
          </div>

          <div>
            <Label htmlFor="guest-images">Screenshots (OCR runs on this device)</Label>
            <Input
              id="guest-images"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/bmp"
              multiple
              className="mt-1"
              onChange={(event) => {
                addImages([...(event.target.files ?? [])]);
                event.target.value = "";
              }}
            />
            {images.length > 0 ? (
              <p className="mt-1 text-xs text-zinc-600">{images.length} image(s) ready.</p>
            ) : null}
            <div className="mt-2 flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={images.length === 0 || busy !== null}
                onClick={() => void runOcr()}
              >
                {busy === "ocr" ? "Reading…" : "Read screenshots"}
              </Button>
              {ocrStatus ? <span className="text-xs text-zinc-600">{ocrStatus}</span> : null}
            </div>
          </div>

          <details>
            <summary className="cursor-pointer text-sm font-medium text-zinc-600">
              Details (optional)
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {(Object.keys(FIELD_INPUTS) as FieldKey[]).map((key) => (
                <div key={key}>
                  <Label htmlFor={`guest-${key}`}>{FIELD_INPUTS[key]}</Label>
                  <Input
                    id={`guest-${key}`}
                    type={key === "posted_at" || key === "expires_at" ? "date" : "text"}
                    value={fields[key]}
                    onChange={(event) =>
                      setFields((prev) => ({ ...prev, [key]: event.target.value }))
                    }
                    className="mt-1"
                  />
                </div>
              ))}
            </div>
          </details>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" onClick={check} disabled={busy !== null}>
              Check the post
            </Button>
            <span className="text-xs text-zinc-500">No account needed. Nothing is saved yet.</span>
          </div>
          {message ? (
            <p className="text-sm text-amber-800" role="status">
              {message}
            </p>
          ) : null}

          {candidates.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-md border border-zinc-200 p-3">
              {candidates.map((candidate, index) => (
                <Button
                  key={index}
                  type="button"
                  variant="ghost"
                  className="justify-start text-left"
                  onClick={() => {
                    setDescription(candidate);
                    setCandidates([]);
                    setMessage("Post selected. Click Check the post.");
                  }}
                >
                  Post {index + 1}: {candidate.replace(/\s+/g, " ").slice(0, 90)}…
                </Button>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {rules && verdict ? (
        <Card>
          <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
            <div className={`rounded-md border p-3 ${verdict.box}`}>
              <span
                className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${verdict.badge}`}
              >
                {verdict.label}
              </span>
              <p className="mt-2 text-sm text-zinc-900">
                This is a warning-signs check of the text, not a judgment about the employer.
              </p>
            </div>

            {rules.hits.length > 0 ? (
              <ul className="flex flex-col gap-3">
                {rules.hits.map((hit, index) => (
                  <li key={`${hit.id}-${index}`} className="rounded-md border border-zinc-200 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{hit.id.replace(/_/g, " ")}</span>
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs">
                        {hit.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-zinc-700">{hit.explanation}</p>
                    <blockquote className="mt-2 border-l-4 border-zinc-300 pl-3 text-sm italic text-zinc-600">
                      “{hit.evidence}”
                    </blockquote>
                  </li>
                ))}
              </ul>
            ) : null}

            <div>
              <h3 className="text-sm font-medium text-zinc-500">Verify it yourself</h3>
              <ul className="mt-2 flex flex-col gap-2">
                {verification.map((item) => (
                  <li key={item.url}>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-medium text-teal-700 underline-offset-2 hover:underline"
                    >
                      {item.label}
                    </a>
                    <p className="text-xs text-zinc-600">{item.description}</p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-md border border-zinc-200 p-3">
              <label className="flex items-start gap-2 text-sm text-zinc-700">
                <input
                  type="checkbox"
                  checked={aiConsent}
                  onChange={(event) => setAiConsent(event.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I understand the post text goes to this server and Groq for an AI explanation (3
                  per day for guests). My name and email are never sent.
                </span>
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                disabled={busy !== null || !aiConsent}
                onClick={() => void askAi()}
              >
                {busy === "ai" ? "Explaining…" : "Get the AI explanation"}
              </Button>
              {aiNote ? <p className="mt-2 text-xs text-zinc-600">{aiNote}</p> : null}
            </div>

            {aiResult ? (
              <div className="flex flex-col gap-3 rounded-md border border-zinc-200 p-3">
                <h3 className="text-sm font-medium text-zinc-500">
                  AI explanation (checked in code)
                </h3>
                {aiResult.red_flags.length > 0 ? (
                  <ul className="flex flex-col gap-2">
                    {aiResult.red_flags.map((flag, index) => (
                      <li key={index} className="rounded-md border border-zinc-200 p-2 text-sm">
                        <span className="font-medium">{flag.issue}</span>
                        <blockquote className="mt-1 border-l-4 border-zinc-300 pl-2 italic text-zinc-600">
                          “{flag.evidence}”
                        </blockquote>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-zinc-600">No additional red flags from the AI.</p>
                )}
                {aiResult.what_to_do.length > 0 ? (
                  <ul className="list-disc pl-5 text-sm text-zinc-700">
                    {aiResult.what_to_do.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={save}
                disabled={busy !== null}
              >
                Save in this browser
              </Button>
              <span className="text-xs text-zinc-500">
                Up to 5 · cleared when browser data is cleared
              </span>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
              Saved in this browser ({guestJobs.length}/5)
            </h2>
            {guestJobs.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  clearGuestJobs(window.localStorage);
                  setGuestJobs([]);
                }}
              >
                Clear all
              </Button>
            ) : null}
          </div>
          {guestJobs.length === 0 ? (
            <p className="mt-2 text-sm text-zinc-600">Nothing saved yet in guest mode.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {guestJobs.map((job) => (
                <li
                  key={job.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-zinc-200 p-2"
                >
                  <button
                    type="button"
                    onClick={() => openSaved(job)}
                    className="min-w-0 text-left"
                  >
                    <span className="block truncate text-sm font-medium">
                      {job.title || "Untitled job"}
                    </span>
                    <span className="text-xs text-zinc-500">
                      {RISK_VIEW[job.riskLevel]?.label ?? job.riskLevel} ·{" "}
                      {new Date(job.savedAt).toLocaleDateString()}
                    </span>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => deleteSaved(job.id)}
                  >
                    Delete
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-zinc-500">
            Guest jobs are stored only in this browser and are never sent to the server. Clearing
            browser data deletes them.{" "}
            <Link href="/login" className="font-medium text-teal-700 underline">
              Sign in
            </Link>{" "}
            for sync, export, and 20 AI checks per day.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
