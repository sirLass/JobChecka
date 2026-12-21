import { describe, expect, it, vi } from "vitest";
import { createToolImpls, normalizeCompanyKey, toolDefs } from "./tools.ts";

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}): Response {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  } as unknown as Response;
}

function fetchMock() {
  return vi.fn() as unknown as typeof fetch;
}

describe("tool definitions", () => {
  it("every definition has an implementation", () => {
    const impls = createToolImpls({ fetch: fetchMock() });
    for (const def of toolDefs) {
      expect(impls[def.function.name]).toBeTypeOf("function");
    }
  });
});

describe("check_email_domain", () => {
  const impls = createToolImpls({ fetch: fetchMock() });

  it("detects free providers", async () => {
    const result = await impls.check_email_domain!({ email: "candidate@gmail.com" });
    expect(result).toMatchObject({ email_domain: "gmail.com", free_provider: true });
  });

  it("matches and mismatches the company website", async () => {
    const match = await impls.check_email_domain!({
      email: "hr@acme.com.ph",
      website: "https://www.acme.com.ph/contact",
    });
    expect(match.match).toBe("match");

    const mismatch = await impls.check_email_domain!({
      email: "hr@other-domain.com",
      website: "https://acme.com.ph",
    });
    expect(mismatch.match).toBe("mismatch");
  });

  it("rejects invalid input", async () => {
    expect(await impls.check_email_domain!({ email: "nope" })).toEqual({ error: "invalid_email" });
  });
});

describe("check_domain_age", () => {
  it("parses the RDAP registration event", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        events: [
          { eventAction: "last changed", eventDate: "2026-11-01T00:00:00Z" },
          { eventAction: "registration", eventDate: "2026-01-01T00:00:00Z" },
        ],
      }),
    ) as unknown as typeof fetch;
    const impls = createToolImpls({
      fetch: fetchImpl,
      now: () => new Date("2026-12-21T00:00:00Z"),
    });

    const result = await impls.check_domain_age!({ domain: "https://www.acme.com.ph/about" });
    expect(result.domain).toBe("acme.com.ph");
    expect(result.registered_at).toBe("2026-01-01T00:00:00.000Z");
    expect(result.age_days).toBe(354);
    expect(result.very_new).toBe(false);
    expect(String((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0])).toContain(
      "rdap.org/domain/acme.com.ph",
    );
  });

  it("returns unknown on HTTP errors or network failures", async () => {
    const httpError = vi.fn(async () =>
      jsonResponse({}, { ok: false, status: 404 }),
    ) as unknown as typeof fetch;
    expect(
      await createToolImpls({ fetch: httpError }).check_domain_age!({ domain: "x.com" }),
    ).toMatchObject({ status: "unknown", reason: "http_404" });

    const failing = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(
      await createToolImpls({ fetch: failing }).check_domain_age!({ domain: "x.com" }),
    ).toMatchObject({ status: "unknown", reason: "lookup_failed" });
  });

  it("rejects invalid domains", async () => {
    const impls = createToolImpls({ fetch: fetchMock() });
    expect(await impls.check_domain_age!({ domain: "not a domain" })).toEqual({
      error: "invalid_domain",
    });
  });
});

describe("check_link_safety", () => {
  it("returns unknown without an API key", async () => {
    const impls = createToolImpls({ fetch: fetchMock() });
    const result = await impls.check_link_safety!({ url: "https://example.com" });
    expect(result.status).toBe("unknown");
    expect(result.reason).toBe("lookup_not_configured");
  });

  it("queries Safe Browsing without opening the link", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ matches: [{ threatType: "SOCIAL_ENGINEERING" }] }),
    );
    const impls = createToolImpls({
      fetch: fetchImpl as unknown as typeof fetch,
      safeBrowsingKey: "test-key",
    });

    const result = await impls.check_link_safety!({ url: "https://suspicious.example/ph" });
    expect(result.status).toBe("suspicious");
    expect(result.threats).toEqual(["SOCIAL_ENGINEERING"]);

    const calls = (fetchImpl as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls).toHaveLength(1);
    expect(String(calls[0]?.[0])).toContain("safebrowsing.googleapis.com");
    expect(String(calls[0]?.[0])).not.toContain("suspicious.example");
  });

  it("reports no match as a clean lookup", async () => {
    const impls = createToolImpls({
      fetch: vi.fn(async () => jsonResponse({})) as unknown as typeof fetch,
      safeBrowsingKey: "test-key",
    });
    expect(await impls.check_link_safety!({ url: "https://example.com" })).toMatchObject({
      status: "no_match",
    });
  });

  it("rejects non-http URLs", async () => {
    const impls = createToolImpls({ fetch: fetchMock() });
    expect(await impls.check_link_safety!({ url: "javascript:alert(1)" })).toEqual({
      error: "invalid_url",
    });
  });
});

describe("check_warning_lists", () => {
  it("matches on the normalized company key", async () => {
    const lookup = vi.fn(async () => [
      {
        list_name: "DMW advisory 2026-01",
        source_url: "https://dmw.gov.ph/advisory",
        entry_key: "acme manpower",
        entry_raw: "ACME Manpower Services",
      },
    ]);
    const impls = createToolImpls({ fetch: fetchMock(), warningListLookup: lookup });

    const result = await impls.check_warning_lists!({
      company_name: "Acme Manpower Services Inc.",
    });
    expect(lookup).toHaveBeenCalledWith("acme manpower services");
    expect(result.status).toBe("match");
    expect((result.matches as unknown[]).length).toBe(1);
  });

  it("is unavailable without a DB lookup", async () => {
    const impls = createToolImpls({ fetch: fetchMock() });
    expect(await impls.check_warning_lists!({ company_name: "Acme" })).toMatchObject({
      status: "unavailable",
    });
  });
});

describe("check_user_reports", () => {
  it("returns aggregate counts only", async () => {
    const counts = vi.fn(async () => ({ count: 3, latest: "2026-12-01T00:00:00Z" }));
    const impls = createToolImpls({ fetch: fetchMock(), userReportCounts: counts });

    const result = await impls.check_user_reports!({ company_name: "Acme BPO" });
    expect(counts).toHaveBeenCalledWith({ company_key: "acme bpo" });
    expect(result).toEqual({ report_count: 3, latest_date: "2026-12-01T00:00:00Z" });
  });

  it("requires at least one key", async () => {
    const impls = createToolImpls({ fetch: fetchMock() });
    expect(await impls.check_user_reports!({})).toEqual({ error: "no_keys" });
  });
});

describe("normalizeCompanyKey", () => {
  it("lowercases, strips punctuation and corporate suffixes", () => {
    expect(normalizeCompanyKey("ACME BPO Solutions, Inc.")).toBe("acme bpo solutions");
    expect(normalizeCompanyKey("Cruz & Cruz Manpower Corp.")).toBe("cruz and cruz manpower");
  });
});
