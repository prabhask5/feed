// Fetches the embedding model (spec 14) that apps/web/model/model.json names, and checks
// each file against its SHA-256. A file that is already there and whole is left alone.
//
//   pnpm model            into apps/web/model
//   pnpm model <folder>   into another folder (the manifest is copied beside the files)
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

interface Manifest {
  name: string;
  source: string;
  revision: string;
  files: { name: string; path: string; bytes: number; sha256: string }[];
}
const root = path.resolve(import.meta.dirname, "..");
const home = path.join(root, "apps/web/model");
const manifest = JSON.parse(readFileSync(path.join(home, "model.json"), "utf8")) as Manifest;
const into = path.resolve(process.argv[2] ?? home);
mkdirSync(into, { recursive: true });
if (into !== home) copyFileSync(path.join(home, "model.json"), path.join(into, "model.json"));

const sum = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
for (const file of manifest.files) {
  const target = path.join(into, file.name);
  if (existsSync(target) && sum(readFileSync(target)) === file.sha256) {
    console.info(`[model] ${file.name} is here already`);
    continue;
  }
  const address = `${manifest.source}/resolve/${manifest.revision}/${file.path}`;
  const answer = await fetch(address, { headers: { "User-Agent": "feed-model-fetch" } });
  if (!answer.ok) throw new Error(`${address} answered ${answer.status}`);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  if (sum(bytes) !== file.sha256)
    throw new Error(`${file.name} is not the file the manifest names (its SHA-256 differs).`);
  // Written beside and moved into place, so that a fetch cut short leaves no half a file.
  writeFileSync(`${target}.part`, bytes);
  renameSync(`${target}.part`, target);
  console.info(`[model] ${file.name}: ${bytes.length.toLocaleString("en")} bytes`);
}
console.info(`[model] ${manifest.name} is in ${path.relative(root, into) || "."}`);
