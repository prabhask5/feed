// Bundles the workers into public/workers/. They are built with esbuild, outside Next:
// WebKit strips the URL fragment that Turbopack's worker bootstrap needs.
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

const web = resolve(import.meta.dirname, "..");
const entries = readdirSync(resolve(web, "workers")).filter((file) => file.endsWith(".worker.ts"));
await build({
  entryPoints: Object.fromEntries(
    entries.map((file) => [file.replace(".worker.ts", ""), resolve(web, "workers", file)]),
  ),
  outdir: resolve(web, "public/workers"),
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2022"],
  legalComments: "none",
});
console.info(`[workers] built ${entries.join(", ")}`);
