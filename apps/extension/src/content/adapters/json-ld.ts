/**
 * JSON-LD (`schema.org/JobPosting`) helpers shared by the site adapters.
 *
 * Structured data is far more stable than CSS classes (plan 6.2), so every
 * adapter tries it first and only falls back to site selectors.
 */

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasType(obj: JsonObject, type: string): boolean {
  const t = obj["@type"];
  return t === type || (Array.isArray(t) && t.includes(type));
}

function search(value: unknown, depth = 0): JsonObject | null {
  if (depth > 6) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = search(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!isObject(value)) return null;
  if (hasType(value, "JobPosting")) return value;
  if ("@graph" in value) return search(value["@graph"], depth + 1);
  return null;
}

/** First JobPosting object in any ld+json script, following @graph nesting. */
export function findJobPosting(doc: Document): JsonObject | null {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const parsed: unknown = JSON.parse(script.textContent ?? "");
      const found = search(parsed);
      if (found) return found;
    } catch {
      // Malformed JSON-LD is common on real pages; try the next script.
    }
  }
  return null;
}

/** A JSON-LD value that may be a string, number, or array of them -> joined text. */
export function asText(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    const parts = value.map(asText).filter((v): v is string => Boolean(v));
    return parts.length > 0 ? parts.join(", ") : undefined;
  }
  return undefined;
}

function addressText(value: unknown): string | undefined {
  if (!isObject(value)) return asText(value);
  const address = isObject(value.address) ? value.address : value;
  const parts = [
    asText(address.addressLocality),
    asText(address.addressRegion),
    asText(address.addressCountry),
  ].filter((v): v is string => Boolean(v));
  return parts.length > 0 ? parts.join(", ") : undefined;
}

/** jobLocation can be an object or an array of Place objects. */
export function jsonLdLocation(posting: JsonObject): string | undefined {
  const location = posting.jobLocation;
  if (Array.isArray(location)) {
    for (const item of location) {
      const text = addressText(item);
      if (text) return text;
    }
    return undefined;
  }
  return addressText(location);
}

function formatAmount(value: unknown): string | undefined {
  if (typeof value === "number") return value.toLocaleString("en-PH");
  return asText(value);
}

/** Render baseSalary into the "PHP 25,000/month" style the manual form uses. */
export function jsonLdSalary(posting: JsonObject): string | undefined {
  const salary = posting.baseSalary;
  if (!isObject(salary)) return undefined;
  const value = isObject(salary.value) ? salary.value : salary;
  const amount = formatAmount(value.value ?? value.minValue);
  if (!amount) return undefined;
  const max = formatAmount(value.maxValue);
  const currency = asText(salary.currency) ?? asText(value.currency) ?? "";
  const unit = asText(value.unitText)?.toLowerCase();
  const unitLabel =
    unit === "hour"
      ? "hour"
      : unit === "day"
        ? "day"
        : unit === "week"
          ? "week"
          : unit === "year"
            ? "year"
            : "month";
  const range = max && max !== amount ? `${amount} - ${max}` : amount;
  return `${currency ? `${currency} ` : ""}${range}/${unitLabel}`.trim();
}
