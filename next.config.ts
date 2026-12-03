import type { NextConfig } from "next";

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
    ];
  },
  // Required to support PostHog trailing slash API requests
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
