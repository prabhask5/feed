// Makes the app's icons and its launch images (spec 16): `pnpm icons`. The icon is the edition itself, two
// sheets of paper with the F of the name, and nothing behind it: `icon/icon-day.svg` and
// `icon-night.svg`, which the owner chose and every file is made from. A launch image is the name on the
// plain paper of a Sunday, by day and by night.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as fontkit from "fontkit";
import sharp from "sharp";
import { paperOf } from "../packages/ui-tokens/src/papers.ts";
import {
  HOME_ICON,
  ICONS,
  SCREENS,
  splashFile,
  tabIcon,
  THEMES,
} from "../apps/web/lib/pwa/screens.ts";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "apps/web/public");
const face = fontkit.openSync(
  path.join(out, "fonts/grenze-gotisch-700-normal.woff2"),
) as fontkit.Font;

/** Letters as a path, `size` high from baseline to the top of a capital, with their middle at 0,0. */
function letters(text: string, size: number): string {
  const run = face.layout(text);
  const scale = size / face.capHeight;
  let x = -run.advanceWidth / 2;
  return run.glyphs
    .map((glyph, i) => {
      const at = `translate(${x * scale},${size / 2}) scale(${scale},${-scale})`;
      x += run.positions[i]?.xAdvance ?? 0;
      return `<path transform="${at}" d="${glyph.path.toSVG()}"/>`;
    })
    .join("");
}

const svg = (width: number, height: number, body: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`,
  );

type Theme = (typeof THEMES)[number];
const drawing = (theme: Theme) =>
  readFileSync(path.join(import.meta.dirname, `icon/icon-${theme}.svg`));
/** The drawing, `size` wide. (Drawn from its shapes at that size, and not made smaller.) */
const drawn = (theme: Theme, size: number) =>
  sharp(drawing(theme), { density: (72 * size) / 512 }).resize(size, size);

/**
 * On plain black, which is what iOS puts behind an icon that lets something through. `share`: how much
 * of the width the drawing's square has.
 */
async function onBlack(size: number, share: number): Promise<Buffer> {
  const input = await drawn("night", Math.round(size * share))
    .png()
    .toBuffer();
  return sharp({ create: { width: size, height: size, channels: 3, background: "#000000" } })
    .composite([{ input }])
    .removeAlpha()
    .png()
    .toBuffer();
}

/** Nothing behind it, and next to no room around it: a tab is small. */
async function forTab(theme: Theme, size: number): Promise<Buffer> {
  // (In two steps: in one, sharp would trim first, and pull what is left into a square.)
  const whole = await drawn(theme, 1024).png().toBuffer();
  const { data, info } = await sharp(whole).trim().png().toBuffer({ resolveWithObject: true });
  const mark = Math.round(size * 0.92);
  const inside = info.width > info.height ? { width: mark } : { height: mark };
  const input = await sharp(data).resize(inside).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: "#00000000" } })
    .composite([{ input }])
    .png()
    .toBuffer();
}

const png = async (file: string, image: Buffer) => {
  mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  const made = await sharp(image).png({ palette: true, compressionLevel: 9 }).toBuffer();
  writeFileSync(path.join(out, file), made);
  return made.length;
};

rmSync(path.join(out, "icons"), { recursive: true, force: true });
for (const { file, size, purpose } of ICONS)
  await png(file, await onBlack(size, purpose === "maskable" ? 0.66 : 0.84));
await png(HOME_ICON, await onBlack(180, 0.84));
for (const theme of THEMES) await png(tabIcon(theme), await forTab(theme, 64));

rmSync(path.join(out, "splash"), { recursive: true, force: true });
let bytes = 0;
for (const [width, height, density] of SCREENS)
  for (const theme of THEMES) {
    const { paper, ink } = paperOf(0, theme);
    const [w, h] = [width * density, height * density];
    bytes += await png(
      splashFile(width, height, density, theme),
      svg(
        w,
        h,
        `<rect width="100%" height="100%" fill="${paper}"/><g transform="translate(${w / 2},${h * 0.44})" fill="${ink}">${letters("Feed", 64 * density)}</g>`,
      ),
    );
  }
console.info(
  `Icons, and ${SCREENS.length * THEMES.length} launch images (${Math.round(bytes / 1024)} KB).`,
);
