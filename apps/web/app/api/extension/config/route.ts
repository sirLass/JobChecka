import { NextResponse } from "next/server";

/**
 * GET /api/extension/config — public, unauthenticated config for the Chrome
 * extension: the Supabase URL + anon key it needs to refresh its own session,
 * and the list of sites with approved one-click capture.
 *
 * PRD v0.2: the extension reads no job-site pages, so `captureSites` is empty.
 * If a site is ever approved (written permission / terms allow it), it is
 * added here behind this same remote switch.
 *
 * Only public values are returned (the anon key ships in every browser
 * bundle). The service-role key and AI keys never leave the server.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? null,
    supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? null,
    captureSites: [],
  });
}
