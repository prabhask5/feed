// The app as an installable thing (spec 16): its manifest, icons and launch images.
import { existsSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { manifestOf } from "@web/lib/pwa/manifest.ts";
import {
  HOME_ICON,
  ICONS,
  SCREENS,
  splashFile,
  splashMedia,
  tabIcon,
  THEMES,
} from "@web/lib/pwa/screens.ts";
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
  });

  /** The four corners of a picture, and whether anything in it lets something through. */
  const look = async (file: string) => {
    const { data, info } = await sharp(fromRoot("apps/web/public", file.slice(1)))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => {
      const from = (y * info.width + x) * 4;
      return [...data.subarray(from, from + 4)];
    };
    const [right, foot] = [info.width - 1, info.height - 1];
    return {
      size: [info.width, info.height],
      corners: [at(0, 0), at(right, 0), at(0, foot), at(right, foot)],
      isWhole: data.every((value, i) => i % 4 !== 3 || value === 255),
      at,
    };
  };

  it("has the drawing on plain black on a Home Screen, in the sizes it says", async () => {
    for (const { file, size } of [...ICONS, { file: HOME_ICON, size: 180 }]) {
      const { size: is, corners, isWhole } = await look(file);
      expect(is, file).toEqual([size, size]);
      expect(corners, file).toEqual(Array.from({ length: 4 }, () => [0, 0, 0, 255]));
      expect(isWhole, `${file} lets nothing through`).toBe(true);
    }
  });

  it("has all of the drawing where a launcher cuts a circle", async () => {
    const { file, size } = ICONS.find(({ purpose }) => purpose === "maskable")!;
    const { at } = await look(file);
    for (let y = 0; y < size; y += 2)
      for (let x = 0; x < size; x += 2)
        if (Math.hypot(x - size / 2, y - size / 2) > size * 0.4)
          expect(at(x, y).slice(0, 3), `${x}, ${y}`).toEqual([0, 0, 0]);
  });

  it("has the drawing alone in a tab, one for the day and one for the night", async () => {
    const [day, night] = [await look(tabIcon("day")), await look(tabIcon("night"))];
    for (const { corners, size } of [day, night]) {
      expect(size).toEqual([64, 64]);
      expect(corners.map((each) => each[3])).toEqual([0, 0, 0, 0]);
    }
    expect(day.at(44, 44)).not.toEqual(night.at(44, 44));
  });

  it("opens with the icon it has", () => {
    const opening = readFileSync(fromRoot("packages/press/src/opening.ts"), "utf8");
    for (const theme of THEMES) {
      const drawing = readFileSync(fromRoot(`scripts/icon/icon-${theme}.svg`), "utf8");
      for (const [, shape] of drawing.matchAll(/ d="([^"]+)"/g)) expect(opening).toContain(shape);
      for (const [colour] of drawing.matchAll(/#[0-9a-f]{6}/g)) expect(opening).toContain(colour);
    }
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
