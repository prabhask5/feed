// Writes the width of every character of the reading face into
// apps/web/lib/feed/metrics.json: `pnpm metrics`. With it the height of a thought is known
// from its text alone, without asking the browser to lay it out (spec 17).
import { writeFileSync } from "node:fs";
import path from "node:path";
import * as fontkit from "fontkit";

const root = path.resolve(import.meta.dirname, "..");
const font = fontkit.openSync(
  path.join(root, "apps/web/public/fonts/fraunces-400-normal.woff2"),
) as fontkit.Font;

const advances: Record<string, number> = {};
for (const codePoint of font.characterSet) {
  const glyph = font.glyphForCodePoint(codePoint);
  // In thousandths of an em, which is as fine as a pixel at any size Feed sets.
  advances[String.fromCodePoint(codePoint)] = Math.round(
    (glyph.advanceWidth / font.unitsPerEm) * 1000,
  );
}
const widths = Object.values(advances).sort((a, b) => a - b);
const out = path.join(root, "apps/web/lib/feed/metrics.json");
writeFileSync(
  out,
  `${JSON.stringify({ face: "Fraunces", fallback: widths[Math.floor(widths.length / 2)], advances })}\n`,
);
console.info(`${Object.keys(advances).length} characters → ${path.relative(root, out)}`);
