import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Synth",
    short_name: "Synth",
    description: "Drop any link. Listen to it like a podcast.",
    id: "/",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0b09",
    theme_color: "#0b0b09",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
