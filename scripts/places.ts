// Makes apps/web/public/geo/places.bin, the list the device names places from (spec 10),
// out of GeoNames' files (geonames.org, CC BY 4.0):
//   node scripts/places.ts path/to/folder
// where the folder holds cities500.txt, admin1CodesASCII.txt and countryInfo.txt from
// https://download.geonames.org/export/dump/. The layout is described in
// packages/shared/src/geo.ts; the file is that layout, gzipped.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const folder = process.argv[2];
if (!folder) throw new Error("Give the folder that holds the GeoNames files.");
const lines = (file: string) =>
  readFileSync(path.join(folder, file), "utf8")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.split("\t"));

// "US.NY" → "New York"; "US" → "United States".
const admin1 = new Map(lines("admin1CodesASCII.txt").map((f) => [f[0] as string, f[1] as string]));
const countries = new Map(lines("countryInfo.txt").map((f) => [f[0] as string, f[4] as string]));

const encoder = new TextEncoder();
/** A name in at most 255 bytes, cut between characters. */
function nameBytes(name: string): Uint8Array {
  let bytes = encoder.encode(name);
  for (let cut = name.length - 1; bytes.length > 255; cut--)
    bytes = encoder.encode(name.slice(0, cut));
  return bytes;
}

interface Place {
  cell: number;
  east: number;
  north: number;
  region: number;
  population: number;
  name: Uint8Array;
}
const regions: string[] = [];
const regionIndex = new Map<string, number>();
const places: Place[] = [];
for (const f of lines("cities500.txt")) {
  const [lat, lng] = [Number(f[4]), Number(f[5])];
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !f[1]) continue;
  const [row, column] = [Math.min(179, Math.floor(lat) + 90), Math.min(359, Math.floor(lng) + 180)];
  // The region a place is said to be in: its first-order division, or failing that its country.
  const region = admin1.get(`${f[8]}.${f[10]}`) ?? countries.get(f[8] as string) ?? "";
  let index = regionIndex.get(region);
  if (index === undefined) {
    index = regions.length;
    regions.push(region);
    regionIndex.set(region, index);
  }
  places.push({
    cell: row * 360 + column,
    // To a 4,096th of a degree (27 m at most), which is plenty for naming a town and packs
    // smaller than the 2 m a u16 could hold.
    east: Math.min(4095, Math.floor((lng - Math.floor(lng)) * 4096)) * 16,
    north: Math.min(4095, Math.floor((lat - Math.floor(lat)) * 4096)) * 16,
    region: index,
    population: Math.min(255, Math.round(Math.log2(Number(f[14]) + 1) * 8)),
    name: nameBytes(f[1] as string),
  });
}
if (regions.length > 65535) throw new Error("More regions than a u16 can number.");
// By cell, and within a cell in the order of the file's ids, so that the list is the same every time.
places.sort((a, b) => a.cell - b.cell);

const regionBytes = regions.map((name) => nameBytes(name));
const namesLength = places.reduce((sum, p) => sum + p.name.length, 0);
const regionsLength = regionBytes.reduce((sum, b) => sum + 1 + b.length, 0);
const CELLS = 360 * 180;
const n = places.length;
const out = new Uint8Array(24 + (CELLS + 1) * 4 + n * 8 + namesLength + regionsLength);
const view = new DataView(out.buffer);
out.set(encoder.encode("FDGEO1"));
[n, regions.length, namesLength, regionsLength].forEach((value, i) =>
  view.setUint32(8 + i * 4, value, true),
);
let at = 24;
let next = 0;
for (let cell = 0; cell <= CELLS; cell++) {
  while (next < n && (places[next] as Place).cell < cell) next++;
  view.setUint32(at, next, true);
  at += 4;
}
for (const key of ["east", "north", "region"] as const) {
  for (const place of places) {
    view.setUint16(at, place[key], true);
    at += 2;
  }
}
for (const place of places) out[at++] = place.population;
for (const place of places) out[at++] = place.name.length;
for (const place of places) {
  out.set(place.name, at);
  at += place.name.length;
}
for (const bytes of regionBytes) {
  out[at++] = bytes.length;
  out.set(bytes, at);
  at += bytes.length;
}

const target = path.resolve(import.meta.dirname, "../apps/web/public/geo/places.bin");
mkdirSync(path.dirname(target), { recursive: true });
const packed = gzipSync(out, { level: 9 });
writeFileSync(target, packed);
console.info(
  `${n} places in ${regions.length} regions: ${out.length} bytes, ${packed.length} packed.`,
);
