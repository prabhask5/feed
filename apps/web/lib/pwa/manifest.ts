import type { MetadataRoute } from "next";
import { paperOf } from "@feed/ui-tokens/papers";
import { ICONS } from "./screens";

/** What Feed is on a Home Screen, opened at `start`: the journal, or the demo beside it. */
export function manifestOf(name: string, start: "/" | "/demo"): Response {
  const manifest: MetadataRoute.Manifest = {
    name,
    short_name: name,
    description: "A newspaper of your passing thoughts.",
    start_url: start,
    scope: start,
    display: "standalone",
    orientation: "portrait",
    background_color: paperOf(0, "day").paper,
    theme_color: paperOf(0, "day").paper,
    icons: ICONS.map((icon) => ({
      src: `/demo${icon.file}`,
      sizes: `${icon.size}x${icon.size}`,
      type: "image/png",
      purpose: icon.purpose,
    })),
  };
  return Response.json(manifest, { headers: { "Content-Type": "application/manifest+json" } });
}
