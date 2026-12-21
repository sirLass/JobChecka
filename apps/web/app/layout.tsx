import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "JobSafe Tracker",
    template: "%s · JobSafe Tracker",
  },
  description: "A private job tracker for Philippine job seekers with scam warning checks.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

// Required by the nonce-based CSP in proxy.ts: static pages are rendered at
// build time, before a per-request nonce exists. This app is fully
// per-user/authenticated, so dynamic rendering is the right default.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
