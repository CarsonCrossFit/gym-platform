import type { NextConfig } from "next";

// A new id every deploy: the app compares it with /api/version to know when to reload itself.
const BUILD_ID = (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 12) || "local";

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    serverActions: { bodySizeLimit: "25mb" },
    // Going back to a screen you opened in the last 30 seconds shows it at once (saving anything clears this),
    // and a screen loaded ahead of a tap (pointer resting on a menu item) is used for up to a minute.
    staleTimes: { dynamic: 30, static: 60 },
  },
};

export default nextConfig;
