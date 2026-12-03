// Bundle budgets (spec 17), checked after `pnpm build` against budgets.json:
//  - the JavaScript a first visit to `/` downloads, and that of every other page;
//  - none of it holds code that must load later (the Supabase client, zod);
//  - the stylesheets and preloaded fonts of each page;
//  - the baked art and the geocoder data, when they exist.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
const web = resolve(root, "apps/web");
const app = resolve(web, ".next/server/app");
const budgets = JSON.parse(readFileSync(resolve(root, "budgets.json"), "utf8")).bundle;

// A string that only exists in the code named, wherever the bundler puts it.
const LATER = { "the Supabase client": "GoTrueClient", zod: "ZodError" };

if (!existsSync(resolve(app, "index.html"))) {
  console.error("No production build found. Run `pnpm build` first.");
  process.exit(1);
}

const kb = (bytes) => bytes / 1024;
const gzip = (file) => gzipSync(readFileSync(file), { level: 9 }).length;
/** The file behind a URL of the app: one of Next's own, or one from `public/`. */
const asset = (src) => {
  const file = decodeURIComponent(src.split("?")[0]);
  return file.startsWith("/_next/")
    ? resolve(web, ".next", file.slice("/_next/".length))
    : resolve(web, "public", file.slice(1));
};

/** Every prerendered page: its route and its HTML file. Next's own error pages are not ours. */
function pages(dir = app, prefix = "") {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith("_")) continue;
    if (entry.isDirectory()) {
      found.push(...pages(resolve(dir, entry.name), `${prefix}/${entry.name}`));
    } else if (entry.name.endsWith(".html")) {
      const name = entry.name.slice(0, -".html".length);
      const route = name === "index" && prefix === "" ? "/" : `${prefix}/${name}`;
      found.push({ route, file: resolve(dir, entry.name) });
    }
  }
  return found.sort((a, b) => a.route.localeCompare(b.route));
}

function dirBytes(dir) {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const name of readdirSync(dir, { recursive: true })) {
    const stat = statSync(resolve(dir, String(name)));
    if (stat.isFile()) total += stat.size;
  }
  return total;
}

let failed = false;
const report = (ok, label, value, limit, note = "") => {
  if (!ok) failed = true;
  console.info(
    `  ${ok ? "ok  " : "FAIL"}  ${label.padEnd(28)} ${value.toFixed(2).padStart(8)} KB (limit ${limit})${note}`,
  );
};

console.info("Initial JavaScript per page, gzip:");
const styles = [];
for (const { route, file } of pages()) {
  const html = readFileSync(file, "utf8");
  const tags = (name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "g"))].map((m) => m[0]);
  // The `nomodule` polyfills are skipped: no browser the app supports downloads them.
  const scripts = [
    ...new Set(
      tags("script")
        .filter((tag) => !/\bnomodule\b/i.test(tag))
        .map((tag) => /\bsrc="(\/_next\/[^"]+\.js[^"]*)"/.exec(tag)?.[1])
        .filter(Boolean),
    ),
  ];
  if (scripts.length === 0)
    throw new Error(`No scripts found for ${route}; the check needs updating.`);
  const total = scripts.reduce((sum, src) => sum + gzip(asset(src)), 0);
  const early = Object.entries(LATER)
    .filter(([, marker]) => scripts.some((src) => readFileSync(asset(src)).includes(marker)))
    .map(([name]) => name);
  const limit = route === "/" ? budgets.initialJsHomeKb : budgets.initialJsOtherKb;
  report(
    kb(total) <= limit && early.length === 0,
    route,
    kb(total),
    limit,
    early.length ? `  loads too early: ${early.join(", ")}` : "",
  );

  const links = tags("link");
  const href = (tag) => /\bhref="(\/[^"]+)"/.exec(tag)?.[1];
  const css = links
    .filter((tag) => /rel="stylesheet"/.test(tag))
    .map(href)
    .filter(Boolean);
  const fonts = links
    .filter((tag) => /rel="preload"/.test(tag) && /as="font"/.test(tag))
    .map(href)
    .filter(Boolean);
  styles.push({
    route,
    bytes:
      css.reduce((sum, src) => sum + gzip(asset(src)), 0) +
      fonts.reduce((sum, src) => sum + statSync(asset(src)).size, 0),
  });
}

console.info("Stylesheets (gzip) and preloaded fonts per page:");
for (const { route, bytes } of styles) {
  report(
    kb(bytes) <= budgets.criticalCssAndFontsKb,
    route,
    kb(bytes),
    budgets.criticalCssAndFontsKb,
  );
}

console.info("Assets precached after launch:");
const art = kb(dirBytes(resolve(web, "public/art")));
report(art <= budgets.bakedArtKb, "baked art", art, budgets.bakedArtKb);
const geo = kb(dirBytes(resolve(web, "public/geo")));
report(geo <= budgets.geocoderKb, "geocoder data", geo, budgets.geocoderKb);

if (failed) {
  console.error("A bundle budget is exceeded.");
  process.exit(1);
}
