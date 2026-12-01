// Bakes the art that is made of pixels: paper stocks and ink textures (spec 03).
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

const art = path.resolve(import.meta.dirname, "../apps/web/public/art");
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
  const expected = new Set(assets.map((a) => a.file));
  for (const file of Object.keys(manifest))
    if (!expected.has(file)) problems.push(`${file}: no longer made`);
  if (problems.length) {
    console.error(
      `Baked art has drifted. Run \`pnpm bake\` and commit the result.\n  ${problems.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.info(`${assets.length} baked assets match the toolkit.`);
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
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  const files = readdirSync(art, { recursive: true }).length;
  console.info(
    `${(total / 1024).toFixed(0)} KB in ${assets.length} assets (${files} entries in public/art).`,
  );
}
