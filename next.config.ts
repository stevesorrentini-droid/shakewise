import type { NextConfig } from "next";

// HeyCatch short links: one letter or digit per channel (shakewise.app/i for Instagram), each
// sent to the home page with what HeyCatch reads to credit the visit. First match wins.
const CATCH_PLATFORMS: Record<string, string> = {
  x: "x",
  f: "facebook",
  i: "instagram",
  r: "reddit",
  l: "linkedin",
  t: "tiktok",
  y: "youtube",
  h: "threads",
  p: "pinterest",
};

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Security headers on every response. The Content-Security-Policy only covers what the site never
  // does (being framed by another site, changing <base>, plugins), so it can't block the site's own
  // scripts. Tightening it to script/connect sources should start as Report-Only with a report endpoint.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Browser features the site may use: the microphone (counting by voice) and the camera (photos
          // of invoices), on this site only. Everything else is off, here and in anything it embeds.
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()",
          },
        ],
      },
    ];
  },
  // PostHog: send analytics through our own domain (/ingest) so ad blockers don't drop them.
  async rewrites() {
    return [
      {
        source: "/ingest/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ingest/array/:path*",
        destination: "https://us-assets.i.posthog.com/array/:path*",
      },
      {
        source: "/ingest/:path*",
        destination: "https://us.i.posthog.com/:path*",
      },
    ];
  },
  // Short links for social bios: Instagram shows the address itself on the profile, so the link in
  // bio is shakewise.app/ig rather than a long tracking address. Temporary (307), so it can change.
  async redirects() {
    return [
      {
        source: "/ig",
        destination: "/?utm_source=ig&utm_medium=social&utm_content=link_in_bio",
        permanent: false,
      },
      ...Object.entries(CATCH_PLATFORMS).map(([letter, platform]) => ({
        source: `/${letter}`,
        destination: `/?utm_source=${platform}&utm_campaign=heycatch&utm_content=${letter}`,
        permanent: false,
      })),
      {
        source: "/:l([a-z0-9])",
        destination: "/?utm_campaign=heycatch&utm_content=:l",
        permanent: false,
      },
    ];
  },
  // Required to support PostHog trailing slash API requests
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
