import { NextResponse } from "next/server";

/**
 * GET /api/extension/config — public, unauthenticated config for the Chrome
 * extension: per-adapter kill switches and the Supabase URL + anon key the
 * extension needs to refresh its own session.
 *
 * Only public values are returned (the anon key is shipped in every browser
 * bundle). The service-role key and AI keys never leave the server.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    adapters: {
      jobstreet: process.env.EXTENSION_ADAPTER_JOBSTREET !== "off",
      indeed: process.env.EXTENSION_ADAPTER_INDEED !== "off",
    },
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? null,
    supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? null,
  });
}
