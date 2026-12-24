import type { MetadataRoute } from "next";
import { paperOf } from "@feed/ui-tokens/papers";
import { ICONS } from "../lib/pwa/screens";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Feed",
    short_name: "Feed",
    description: "A newspaper of your passing thoughts.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: paperOf(0, "day").paper,
    theme_color: paperOf(0, "day").paper,
    icons: ICONS.map((icon) => ({
      src: icon.file,
      sizes: `${icon.size}x${icon.size}`,
      type: "image/png",
      purpose: icon.purpose,
    })),
  };
}
