import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
