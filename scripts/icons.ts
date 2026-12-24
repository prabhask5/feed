// Makes the app's icons and its launch images (spec 16): `pnpm icons`. The icon is the first letter
// of the name on Wednesday's paper, under the double rule; a launch image is the name on the plain
// paper of a Sunday, by day and by night.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as fontkit from "fontkit";
import sharp from "sharp";
import { paperOf, type Paper } from "../packages/ui-tokens/src/papers.ts";
import { SCREENS, splashFile, THEMES } from "../apps/web/lib/pwa/screens.ts";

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

/** `inset`: how much of the edge a launcher may cut away, as a share of the whole. */
function icon(size: number, { paper, ink, spot }: Paper, inset = 0): Buffer {
  const k = (size * (1 - inset * 2)) / 100;
  return svg(
    size,
    size,
    `<rect width="100%" height="100%" fill="${paper}"/>
     <g transform="translate(${size / 2},${size / 2}) scale(${k})" fill="${ink}">
       <rect x="-33" y="-35" width="66" height="5"/><rect x="-33" y="-28" width="66" height="1.4"/>
       <g transform="translate(0,3.500)">${letters("F", 48)}</g>
       <rect x="-33" y="36" width="66" height="3" fill="${spot}"/>
     </g>`,
  );
}

const png = async (file: string, image: Buffer) => {
  mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  const made = await sharp(image).png({ palette: true, compressionLevel: 9 }).toBuffer();
  writeFileSync(path.join(out, file), made);
  return made.length;
};

const wednesday = paperOf(3, "day");
await png("/icons/icon-192.png", icon(192, wednesday));
await png("/icons/icon-512.png", icon(512, wednesday));
await png("/icons/maskable-512.png", icon(512, wednesday, 0.1));
await png("/icons/apple-touch-icon.png", icon(180, wednesday));
await png("/icons/favicon-32.png", icon(32, wednesday, -0.12));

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
