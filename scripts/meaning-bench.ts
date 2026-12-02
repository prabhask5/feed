// Compares embedding models for meaning (spec 14) on the labelled fixture: how often a
// thought's ten nearest are of its own kind, and how fast each reads. This is how the model
// in apps/web/model was chosen; run it again before choosing another.
//
//   node scripts/meaning-bench.ts <folder> [<folder> …]
//
// Each folder holds a model as the server wants it: `model.json` (name, dimensions, pool,
// prefix, maxTokens, files) beside the files it names.
import { readFileSync } from "node:fs";
import path from "node:path";
import { loadModel } from "../apps/web/lib/server/meaning/embed.ts";

const root = path.resolve(import.meta.dirname, "..");
const { thoughts } = JSON.parse(
  readFileSync(path.join(root, "tests/fixtures/meaning.json"), "utf8"),
) as { thoughts: { theme: string; lang: string; text: string }[] };
const folders = process.argv.slice(2);
if (folders.length === 0) folders.push(path.join(root, "apps/web/model"));

const dot = (a: Float32Array, b: Float32Array) =>
  a.reduce((sum, x, i) => sum + x * (b[i] as number), 0);
const rows: Record<string, string | number>[] = [];
for (const folder of folders) {
  const model = await loadModel(path.resolve(folder), 2);
  if (!model) {
    console.error(`[bench] no model in ${folder}`);
    continue;
  }
  await model.embed(["warm"]);
  const began = performance.now();
  const vectors = await model.embed(thoughts.map((thought) => thought.text));
  const seconds = (performance.now() - began) / 1000;
  const recall = (keep: (lang: string) => boolean) => {
    let [sum, asked] = [0, 0];
    thoughts.forEach((query, q) => {
      if (!keep(query.lang)) return;
      const nearest = thoughts
        .map((_, j) => ({ j, near: j === q ? -2 : dot(vectors[q]!, vectors[j]!) }))
        .sort((a, b) => b.near - a.near)
        .slice(0, 10);
      const same = thoughts.filter((t, j) => j !== q && t.theme === query.theme).length;
      sum +=
        nearest.filter(({ j }) => thoughts[j]!.theme === query.theme).length / Math.min(10, same);
      asked++;
    });
    return (sum / Math.max(1, asked)).toFixed(3);
  };
  rows.push({
    model: model.manifest.name,
    megabytes: Math.round(model.manifest.files.reduce((sum, file) => sum + file.bytes, 0) / 1e6),
    "recall@10": recall(() => true),
    English: recall((lang) => lang === "en"),
    "other languages": recall((lang) => lang !== "en"),
    "thoughts a second": Math.round(thoughts.length / seconds),
  });
  await model.close();
}
for (const row of rows)
  console.info(
    Object.entries(row)
      .map(([name, value]) => `${name}: ${value}`)
      .join("   "),
  );
