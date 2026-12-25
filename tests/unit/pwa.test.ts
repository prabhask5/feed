// The app as an installable thing (spec 16): its manifest, icons and launch images.
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { manifestOf } from "@web/lib/pwa/manifest.ts";
import { ICONS, SCREENS, splashFile, splashMedia, THEMES } from "@web/lib/pwa/screens.ts";
import { fromRoot } from "../support/paths.ts";

const inPublic = (file: string) => existsSync(fromRoot("apps/web/public", file.slice(1)));

describe("the web app manifest", () => {
  it("is installable: a name, a start, standalone display and icons to 512 pixels", async () => {
    const m = (await manifestOf("Feed", "/").json()) as {
      name: string;
      start_url: string;
      display: string;
      background_color: string;
      icons: { sizes: string; purpose: string }[];
    };
    expect(m.name).toBe("Feed");
    expect(m.start_url).toBe("/");
    expect(m.display).toBe("standalone");
    expect(m.background_color).toMatch(/^#[0-9a-f]{6}$/);
    const sizes = m.icons.map((icon) => `${icon.sizes} ${icon.purpose}`);
    expect(sizes).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
  });

  it("names icons that exist", () => {
    for (const icon of ICONS) expect(inPublic(icon.file), icon.file).toBe(true);
    expect(inPublic("/icons/apple-touch-icon.png")).toBe(true);
    expect(inPublic("/icons/favicon-32.png")).toBe(true);
  });
});

describe("launch images", () => {
  it("exist for every listed screen, by day and by night", () => {
    expect(SCREENS.length).toBeGreaterThanOrEqual(16);
    for (const [width, height, density] of SCREENS) {
      for (const theme of THEMES) {
        expect(
          inPublic(splashFile(width, height, density, theme)),
          `${width}x${height}@${density} ${theme}`,
        ).toBe(true);
      }
    }
  });

  it("are chosen by the screen's exact size, density and theme", () => {
    expect(splashMedia(393, 852, 3, "night")).toBe(
      "(device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait) and (prefers-color-scheme: dark)",
    );
    const all = SCREENS.flatMap(([w, h, d]) => THEMES.map((theme) => splashMedia(w, h, d, theme)));
    expect(new Set(all).size).toBe(all.length);
  });
});
