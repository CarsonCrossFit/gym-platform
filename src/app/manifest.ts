import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: process.env.NEXT_PUBLIC_APP_NAME || "Gym app",
    short_name: process.env.NEXT_PUBLIC_APP_SHORT_NAME || "Gym",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#f6f6f7",
    theme_color: "#111114",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
