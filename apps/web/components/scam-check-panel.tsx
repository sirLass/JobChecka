import { LIMITS_STATEMENT } from "@jobsafe/shared";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckActions } from "@/components/check-actions";
import { CheckPoller } from "@/components/check-poller";
import { buildVerificationLinks, type VerificationInput } from "@/lib/verification/links";

/**
 * Scam-check verdict panel (PRD 5.2 "Output shown to the user").
 * Word rules: results describe warning signs, never certify anything as safe
 * or legit, and never accuse a named company. Server component; the poller and
 * feedback buttons are small client islands.
 */

export interface CheckRuleHit {
  id: string;
  severity: "low" | "medium" | "high";
  evidence: string;
  explanation: string;
}

export interface AiRedFlag {
  issue: string;
  evidence: string;
  severity: "low" | "medium" | "high";
}

/** Validated AI explanation stored in scam_checks.result (PRD 6.2). */
export interface AiCheckResult {
  risk_level: string;
  confidence: string;
  red_flags: AiRedFlag[];
  missing_info: string[];
  positive_signs: string[];
  what_to_do: string[];
  limits: string;
}

export interface ScamCheckView {
  risk_level: string;
  confidence: string;
  rules_fired: CheckRuleHit[];
  used_ai: boolean;
  created_at: string;
  status?: string;
  result?: AiCheckResult | null;
  error?: string | null;
}

const RULE_LABELS: Record<string, string> = {
  fee_request: "Fee request",
  off_platform_chat: "Off-platform chat",
  free_email: "Free email contact",
  email_website_mismatch: "Email/website mismatch",
  unrealistic_pay: "Unrealistic pay",
  vague_duties: "Vague duties",
  missing_identity: "Missing identity",
  urgency_pressure: "Urgency pressure",
  sensitive_data: "Sensitive data requests",
  suspicious_link: "Suspicious link",
};

const VERDICTS: Record<
  string,
  { label: string; body: string; badgeClass: string; boxClass: string } | undefined
> = {
  high_risk: {
    label: "Warning signs found",
    body: "This post shows strong warning signs. Do not send money, IDs, or codes, and verify the employer independently before applying.",
    badgeClass: "bg-red-100 text-red-800",
    boxClass: "border-red-300 bg-red-50",
  },
  caution: {
    label: "Some warning signs",
    body: "A few things deserve a closer look before you continue. Verify the details below yourself.",
    badgeClass: "bg-amber-100 text-amber-800",
    boxClass: "border-amber-300 bg-amber-50",
  },
  low_signals: {
    label: "No red flags found",
    body: "Nothing in the post text triggered the warning rules. That is not a guarantee — check the employer yourself using the links below.",
    badgeClass: "bg-emerald-100 text-emerald-800",
    boxClass: "border-emerald-300 bg-emerald-50",
  },
};

const SEVERITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

function severityBadgeClass(severity: string): string {
  if (severity === "high") return "bg-red-100 text-red-800";
  if (severity === "medium") return "bg-amber-100 text-amber-800";
  return "bg-zinc-100 text-zinc-800";
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-zinc-500">{title}</h3>
      {children}
    </div>
  );
}

export function ScamCheckPanel({
  check,
  verification,
  jobId,
}: {
  check: ScamCheckView | null;
  verification: VerificationInput;
  jobId?: string;
}) {
  const links = buildVerificationLinks(verification);
  const verdict = check ? VERDICTS[check.risk_level] : undefined;
  const hits = check
    ? [...(check.rules_fired ?? [])].sort(
        (a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9),
      )
    : [];
  const ai = check?.result ?? null;
  const pending = check?.status === "pending" || check?.status === "running";
  const failed = check?.status === "failed";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Scam check</CardTitle>
        <CardDescription>
          {check
            ? check.used_ai
              ? "Rules plus an AI explanation. Every AI red flag is checked against the post text in code."
              : pending
                ? "Rules result is ready. A deeper AI explanation is running."
                : "Rules-based check of the saved post text."
            : "No scam check recorded for this job yet. Checks run automatically when a post is saved."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {check && verdict ? (
          <div className="flex flex-col gap-4">
            <div className={`rounded-md border p-3 ${verdict.boxClass}`}>
              <span
                className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${verdict.badgeClass}`}
              >
                {verdict.label}
              </span>
              <p className="mt-2 text-sm text-zinc-900">{verdict.body}</p>
              <p className="mt-1 text-xs text-zinc-600">
                Confidence: {ai?.confidence ?? check.confidence}
              </p>
            </div>

            {pending && jobId ? (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3">
                <p className="text-sm text-amber-900">
                  The AI explanation is still running. You can leave this page; the result is saved
                  when it finishes.
                </p>
                <div className="mt-2">
                  <CheckPoller jobId={jobId} status={check.status} />
                </div>
              </div>
            ) : null}

            {failed ? (
              <p className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                The deeper check did not finish. The rules result below still applies.
                {jobId ? " You can re-run it." : ""}
              </p>
            ) : null}

            {hits.length > 0 ? (
              <Section title="What the rules noticed">
                <ul className="mt-2 flex flex-col gap-3">
                  {hits.map((hit, i) => (
                    <li key={`${hit.id}-${i}`} className="rounded-md border border-zinc-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-zinc-900">
                          {RULE_LABELS[hit.id] ?? hit.id}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${severityBadgeClass(hit.severity)}`}
                        >
                          {hit.severity}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-zinc-700">{hit.explanation}</p>
                      {hit.evidence ? (
                        <blockquote className="mt-2 border-l-4 border-zinc-300 pl-3 text-sm italic text-zinc-600">
                          “{hit.evidence}”
                        </blockquote>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {ai && ai.red_flags.length > 0 ? (
              <Section title="Red flags from the AI explanation">
                <ul className="mt-2 flex flex-col gap-3">
                  {ai.red_flags.map((flag, i) => (
                    <li
                      key={`${flag.issue}-${i}`}
                      className="rounded-md border border-zinc-200 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-zinc-900">{flag.issue}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${severityBadgeClass(flag.severity)}`}
                        >
                          {flag.severity}
                        </span>
                      </div>
                      <blockquote className="mt-2 border-l-4 border-zinc-300 pl-3 text-sm italic text-zinc-600">
                        “{flag.evidence}”
                      </blockquote>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {ai && ai.missing_info.length > 0 ? (
              <Section title="Missing information">
                <ul className="mt-1 list-disc pl-5 text-sm text-zinc-700">
                  {ai.missing_info.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {ai && ai.positive_signs.length > 0 ? (
              <Section title="Positive signs">
                <ul className="mt-1 list-disc pl-5 text-sm text-zinc-700">
                  {ai.positive_signs.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {ai && ai.what_to_do.length > 0 ? (
              <Section title="What to do next">
                <ul className="mt-1 list-disc pl-5 text-sm text-zinc-700">
                  {ai.what_to_do.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {links.length > 0 ? (
              <Section title="Verify it yourself">
                <ul className="mt-2 flex flex-col gap-2">
                  {links.map((link) => (
                    <li key={link.url}>
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-medium text-teal-700 underline-offset-2 hover:underline"
                      >
                        {link.label}
                      </a>
                      <p className="text-xs text-zinc-600">{link.description}</p>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            <p className="text-xs text-zinc-500">{LIMITS_STATEMENT}</p>

            {jobId ? <CheckActions jobId={jobId} /> : null}
          </div>
        ) : (
          <p className="text-sm text-zinc-600">
            Until a check is recorded, be cautious: never pay fees to apply and hold back IDs or
            bank details until a contract is signed.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
