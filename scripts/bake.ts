// Bakes the art that is made of pixels: paper stocks and ink textures (spec 03), and the
// app's icon and launch images (spec 16).
//
//   pnpm bake           writes apps/web/public/art/ and its manifest
//   pnpm bake:check     fails when the committed art is not what the toolkit makes
//
// The manifest holds two hashes per file. `pixels` is the hash of what the toolkit generated,
// which is the same on every machine; `bytes` is the hash of the encoded file. The check
// regenerates the pixels and compares both, so neither the toolkit nor a file can change
// without the other. It does not re-encode: an encoder may differ between processors.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  grainMask,
  inkMask,
  markerMask,
  paperTile,
  STOCKS,
  washMask,
  type Pixels,
  type StockName,
} from "../packages/paper/src/paper.ts";
import { ornament } from "../packages/paper/src/ornaments.ts";
import { SCREENS, splashFile, THEMES } from "../apps/web/lib/pwa/screens.ts";

const publicDir = path.resolve(import.meta.dirname, "../apps/web/public");
const art = path.join(publicDir, "art");
const manifestFile = path.join(art, "manifest.json");
const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

interface Asset {
  file: string;
  pixels: () => Pixels;
  quality: number;
}

const assets: Asset[] = [];
for (const stock of Object.keys(STOCKS) as StockName[]) {
  // The black stock is the same sheet by day and by night.
  for (const theme of stock === "black" ? (["night"] as const) : (["day", "night"] as const)) {
    for (const scale of [1, 2]) {
      assets.push({
        file: `paper/${stock}-${theme}@${scale}x.webp`,
        pixels: () => paperTile(stock, theme, scale),
        quality: scale === 1 ? 80 : 70,
      });
    }
  }
}
for (const variant of [0, 1, 2]) {
  assets.push({ file: `mask/ink-${variant}.webp`, pixels: () => inkMask(variant, 2), quality: 50 });
  assets.push({
    file: `mask/wash-${variant}.webp`,
    pixels: () => washMask(variant, 2),
    quality: 55,
  });
}
assets.push({ file: "mask/grain.webp", pixels: () => grainMask(2), quality: 50 });
assets.push({ file: "mask/marker.webp", pixels: () => markerMask(2), quality: 60 });

// The app's icon and launch images: a sketchbook and a pencil, drawn with the toolkit on plain
// paper. They are made from an SVG, so their `pixels` hash is that of the drawing itself.
const paperOf = { day: "#f3efe5", night: "#0f0d0b" };
const inkOf = { day: "#23201c", night: "#f0ebdf" };
const accentOf = { day: "#9c3f2a", night: "#f0a08c" };

function emblem(size: number, theme: "day" | "night", scale: number): string {
  const stroke = `fill="none" stroke-linecap="round" stroke-linejoin="round"`;
  return (
    `<g transform="translate(${size / 2} ${size / 2}) scale(${(size * scale) / 100}) translate(-50 -50)">` +
    `<path d="${ornament("book", 7, "chalk")}" ${stroke} stroke="${inkOf[theme]}" stroke-width="3.2"/>` +
    `<g transform="translate(46 2) scale(0.62)"><path d="${ornament("pencil", 9, "ink")}" ${stroke} stroke="${accentOf[theme]}" stroke-width="5"/></g>` +
    `</g>`
  );
}

const picture = (width: number, height: number, theme: "day" | "night", body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
  `<rect width="100%" height="100%" fill="${paperOf[theme]}"/>${body}</svg>`;

interface Drawing {
  file: string;
  svg: string;
}

const drawings: Drawing[] = [
  { file: "icons/icon-192.png", svg: picture(192, 192, "day", emblem(192, "day", 0.7)) },
  { file: "icons/icon-512.png", svg: picture(512, 512, "day", emblem(512, "day", 0.7)) },
  // A maskable icon keeps its drawing inside the middle four fifths.
  { file: "icons/maskable-512.png", svg: picture(512, 512, "day", emblem(512, "day", 0.5)) },
  { file: "icons/apple-touch-icon.png", svg: picture(180, 180, "day", emblem(180, "day", 0.66)) },
  { file: "icons/favicon-32.png", svg: picture(32, 32, "day", emblem(32, "day", 0.86)) },
  ...SCREENS.flatMap(([width, height, density]) =>
    THEMES.map((theme) => {
      const [w, h] = [width * density, height * density];
      const mark = Math.round(Math.min(w, h) * 0.34);
      return {
        file: splashFile(width, height, density, theme).slice(1),
        svg: picture(
          w,
          h,
          theme,
          `<g transform="translate(${(w - mark) / 2} ${(h - mark) / 2})">${emblem(mark, theme, 0.9)}</g>`,
        ),
      };
    }),
  ),
];

type Manifest = Record<string, { pixels: string; bytes: string }>;

if (process.argv.includes("--check")) {
  if (!existsSync(manifestFile)) throw new Error("No baked art found. Run `pnpm bake`.");
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as Manifest;
  const problems: string[] = [];
  for (const asset of assets) {
    const entry = manifest[asset.file];
    const file = path.join(art, asset.file);
    if (!entry || !existsSync(file)) problems.push(`${asset.file}: not baked`);
    else if (entry.pixels !== sha(asset.pixels().data))
      problems.push(`${asset.file}: the toolkit now makes different pixels`);
    else if (entry.bytes !== sha(readFileSync(file)))
      problems.push(`${asset.file}: the file is not the one that was baked`);
  }
  for (const drawing of drawings) {
    const entry = manifest[drawing.file];
    const file = path.join(publicDir, drawing.file);
    if (!entry || !existsSync(file)) problems.push(`${drawing.file}: not baked`);
    else if (entry.pixels !== sha(Buffer.from(drawing.svg)))
      problems.push(`${drawing.file}: the toolkit now draws it differently`);
    else if (entry.bytes !== sha(readFileSync(file)))
      problems.push(`${drawing.file}: the file is not the one that was baked`);
  }
  const expected = new Set([...assets.map((a) => a.file), ...drawings.map((d) => d.file)]);
  for (const file of Object.keys(manifest))
    if (!expected.has(file)) problems.push(`${file}: no longer made`);
  if (problems.length) {
    console.error(
      `Baked art has drifted. Run \`pnpm bake\` and commit the result.\n  ${problems.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.info(`${assets.length + drawings.length} baked assets match the toolkit.`);
} else {
  for (const dir of ["paper", "mask"])
    rmSync(path.join(art, dir), { recursive: true, force: true });
  const manifest: Manifest = {};
  let total = 0;
  for (const asset of assets) {
    const { width, height, data } = asset.pixels();
    const bytes = await sharp(data, { raw: { width, height, channels: 4 } })
      .webp({ quality: asset.quality, alphaQuality: 70, effort: 6, smartSubsample: true })
      .toBuffer();
    const file = path.join(art, asset.file);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    manifest[asset.file] = { pixels: sha(data), bytes: sha(bytes) };
    total += bytes.length;
    console.info(`${(bytes.length / 1024).toFixed(1).padStart(6)} KB  ${asset.file}`);
  }
  for (const dir of ["icons", "splash"])
    rmSync(path.join(publicDir, dir), { recursive: true, force: true });
  let drawn = 0;
  for (const drawing of drawings) {
    const bytes = await sharp(Buffer.from(drawing.svg))
      .png({ palette: true, colours: 32, compressionLevel: 9 })
      .toBuffer();
    const file = path.join(publicDir, drawing.file);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    manifest[drawing.file] = { pixels: sha(Buffer.from(drawing.svg)), bytes: sha(bytes) };
    drawn += bytes.length;
  }
  console.info(`${(drawn / 1024).toFixed(0)} KB in ${drawings.length} icons and launch images.`);
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  const files = readdirSync(art, { recursive: true }).length;
  console.info(
    `${(total / 1024).toFixed(0)} KB in ${assets.length} assets (${files} entries in public/art).`,
  );
}
