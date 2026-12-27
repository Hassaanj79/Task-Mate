import type { MetadataRoute } from "next";
import { APP_NAME, BRAND } from "@/lib/brand";

// Lets people install the app. iPhones show notifications only for installed ones.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: BRAND,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#fafaf8",
    theme_color: "#1c1c1a",
    icons: [{ src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
