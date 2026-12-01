import type { MetadataRoute } from "next";
import { tokens } from "@feed/ui-tokens";
import { ICONS } from "../lib/pwa/screens";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Feed",
    short_name: "Feed",
    description: "A journal of passing thoughts, kept for a lifetime.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: tokens.stocks.watercolour.day,
    theme_color: tokens.stocks.watercolour.day,
    icons: ICONS.map((icon) => ({
      src: icon.file,
      sizes: `${icon.size}x${icon.size}`,
      type: "image/png",
      purpose: icon.purpose,
    })),
  };
}
