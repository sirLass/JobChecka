import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Auth session refresh + route protection + Content Security Policy.
 * (Next 16 "proxy" convention, formerly middleware.ts.)
 *
 * CSP (hardening, plan 10.1): a fresh nonce per request; Next.js applies it to
 * its own scripts/styles automatically. Static pages cannot carry a nonce, so
 * app/layout.tsx forces dynamic rendering. Dev additionally needs
 * 'unsafe-eval' (React debugging) and websocket connections (HMR).
 *
 * Every API route and Server Component re-checks auth itself; this only keeps
 * tokens fresh and short-circuits obvious redirects (Next 16 proxies docs:
 * never rely on proxy alone for authorization).
 *
 * If Supabase env vars are missing we pass through with the CSP applied so
 * pages can show the "missing .env" message.
 */

function buildCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    isDev
      ? "connect-src 'self' ws: wss: https://*.supabase.co"
      : "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

const PROTECTED_PREFIXES = ["/dashboard", "/settings", "/admin", "/mfa"];

export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const freshResponse = () => {
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set("Content-Security-Policy", csp);
    return response;
  };

  let supabaseResponse = freshResponse();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return supabaseResponse;

  const supabase = createServerClient(url, anon, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = freshResponse();
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options),
        );
      },
    },
  });

  // IMPORTANT: no code between client creation and getUser() (token refresh coupling).
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  const path = request.nextUrl.pathname;

  if (!user && PROTECTED_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (user && path === "/login") {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    // Everything except static assets and files with common asset extensions.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?|txt|xml)$).*)",
  ],
};
