import type { NextConfig } from "next";
import path from "node:path";

const securityHeaders = [
  // Stop the site (especially /admin) from being embedded in iframes — clickjacking.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  // Don't let browsers MIME-sniff responses.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Send only the origin on cross-origin navigation.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The site uses none of these device features.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const CARD_ASSETS = ["./src/lib/invite-card-fonts/*.ttf", "./public/invitations/*.jpg", "./public/lora/brand/lora-logo.png"];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.resolve(__dirname),
  // Native Skia canvas for the personalised invitation cards: keep it out of the webpack bundle.
  serverExternalPackages: ["@napi-rs/canvas"],
  // The card routes read the fonts, the built-in backgrounds and the logo from disk at runtime, so the
  // serverless functions must carry those files.
  outputFileTracingIncludes: {
    "/api/invite-card/[token]": CARD_ASSETS,
    "/api/admin/invitations/card-preview": CARD_ASSETS,
    "/api/admin/invitations/events/[id]/invitees/[inviteeId]/card": CARD_ASSETS,
    "/api/admin/invitations/send": CARD_ASSETS,
    "/api/admin/invitations/retry-failed": CARD_ASSETS,
    "/api/admin/invitations/test-send": CARD_ASSETS,
  },
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      // Personal RSVP links: never indexed, never cached by shared caches.
      {
        source: "/rsvp/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      // Personal card images: never indexed; the route sets its own private cache header.
      {
        source: "/api/invite-card/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }],
      },
    ];
  },
  eslint: {
    // Lint errors should not block production builds; run `pnpm lint` separately.
    ignoreDuringBuilds: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      {
        protocol: "https",
        hostname: "static.wixstatic.com",
      },
      {
        protocol: "https",
        hostname: "mapdtulrmocaasewjyrh.supabase.co",
      },
      {
        protocol: "https",
        hostname: "drive.google.com",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
};

export default nextConfig;
