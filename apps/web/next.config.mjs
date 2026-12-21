import { readFileSync } from "node:fs";

/**
 * Single-source configuration (Phase 1).
 *
 * Secrets live in ONE `.env` file at the repo root (modeled by `.env.example`
 * and ignored by git). Next.js normally only reads env files from its own app
 * directory, so we parse the root file here and pass the web app's variables
 * through the `env` config — actual process.env values take precedence.
 */

function readRootEnv() {
  try {
    const raw = readFileSync(new URL("../../.env", import.meta.url), "utf8");
    const out = {};
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      // Strip an inline comment marker and surrounding quotes.
      const hash = value.indexOf(" #");
      if (hash !== -1) value = value.slice(0, hash).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key) out[key] = value;
    }
    return out;
  } catch {
    // No root .env yet — the app surfaces a clear setup message instead.
    return {};
  }
}

const rootEnv = readRootEnv();

// Every value the server may read (secrets included) comes from the single
// root .env. NOTE: `env` is inlined into the bundle at build time wherever it
// is referenced, so NEVER reference a server-only key from client code.
const rootValue = (key) => process.env[key] ?? rootEnv[key];

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Marks that this app's Next.js version was chosen by the security
    // upgrade flow (`next upgrade --agent=security`).
    agentUpgrade: "security",
  },
  env: {
    NEXT_PUBLIC_SUPABASE_URL: rootValue("NEXT_PUBLIC_SUPABASE_URL"),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: rootValue("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    SUPABASE_SERVICE_ROLE_KEY: rootValue("SUPABASE_SERVICE_ROLE_KEY"),
    GROQ_API_KEY: rootValue("GROQ_API_KEY"),
    GROQ_MODEL: rootValue("GROQ_MODEL"),
    SAFE_BROWSING_API_KEY: rootValue("SAFE_BROWSING_API_KEY"),
    AI_DAILY_LIMIT_PER_USER: rootValue("AI_DAILY_LIMIT_PER_USER"),
    AI_PRICE_INPUT_PER_MTOK: rootValue("AI_PRICE_INPUT_PER_MTOK"),
    AI_PRICE_OUTPUT_PER_MTOK: rootValue("AI_PRICE_OUTPUT_PER_MTOK"),
  },
  async headers() {
    return [
      {
        // The Chrome extension calls the API cross-origin with a Bearer token
        // (never cookies), so a wildcard origin is safe here.
        source: "/api/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET,POST,PATCH,DELETE,OPTIONS" },
          { key: "Access-Control-Allow-Headers", value: "authorization,content-type" },
          { key: "Access-Control-Max-Age", value: "86400" },
        ],
      },
    ];
  },
};

export default nextConfig;
