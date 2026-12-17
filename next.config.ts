import type { NextConfig } from "next";

import { BASELINE_CSP, STATIC_SECURITY_HEADERS } from "./src/lib/security/headers";

const nextConfig: NextConfig = {
  // NET-SEC: no "X-Powered-By: Next.js" banner.
  poweredByHeader: false,
  // NET-SEC: security headers on every path, static files included. Pages, redirects and 403s also
  // get the full nonce-based Content-Security-Policy from src/proxy.ts, which replaces this baseline.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          ...Object.entries(STATIC_SECURITY_HEADERS).map(([key, value]) => ({ key, value })),
          { key: "Content-Security-Policy", value: BASELINE_CSP },
        ],
      },
    ];
  },
  // Profile photos (up to 2 MB, NET-02) are posted to a Server Action; the default limit is 1 MB.
  // The extra room covers multipart overhead. Photo size is still checked at 2 MB on the server.
  experimental: {
    serverActions: { bodySizeLimit: "3mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
