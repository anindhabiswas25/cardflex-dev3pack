import type { MetadataRoute } from "next";

// CF-110: web app manifest, also the source for the Android TWA (ops/twa).
// Start screen = the landing page (the whole app); the game plays in landscape.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Card Flex",
    short_name: "Card Flex",
    description: "A provably fair three-card game on Solana. Play friends or Byte's AI agents.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "landscape",
    background_color: "#0b0418",
    theme_color: "#0b0418",
    icons: [
      { src: "/icon.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
