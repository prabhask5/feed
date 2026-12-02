// The embedding model itself (spec 14), as the server runs it: that the files are the ones
// the manifest names, that near thoughts come out near, that it finds its own kind on the
// labelled fixture above the threshold the spec records, and how fast it reads at half the
// processor. Needs the model: `pnpm model`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type LoadedModel,
  loadModel,
  modelAt,
  modelIsWhole,
} from "@web/lib/server/meaning/embed.ts";
import { type MeaningDb, readThoughts, type ToRead } from "@web/lib/server/meaning/job.ts";
import { fromRoot } from "../support/paths.ts";

const DIR = fromRoot("apps/web/model");
const fixture = JSON.parse(readFileSync(fromRoot("tests/fixtures/meaning.json"), "utf8")) as {
  thoughts: { theme: string; lang: string; text: string }[];
};
/** Recall@10 on the fixture must not fall below this (spec 14 records what was measured). */
const RECALL_AT_10 = 0.3;
/** 200,000 thoughts in a night of eight hours is seven a second; the owner's server is scaled from this machine below. */
const NIGHT_PER_SECOND = 200_000 / (8 * 3600);

const dot = (a: Float32Array, b: Float32Array) =>
  a.reduce((sum, x, i) => sum + x * (b[i] as number), 0);
let model: LoadedModel;
beforeAll(async () => {
  const loaded = await loadModel(DIR, 2);
  if (!loaded) throw new Error("The model is not in apps/web/model. Run `pnpm model`.");
  model = loaded;
}, 60_000);
afterAll(() => model?.close());

describe("the embedding model", () => {
  it("is the files its manifest names", () => {
    expect(modelAt(DIR)).toMatchObject({
      name: "all-MiniLM-L6-v2-q8",
      dimensions: 384,
      pool: "mean",
    });
    expect(modelIsWhole(DIR)).toBe(true);
    expect(modelAt(fromRoot("tests/fixtures"))).toBeNull();
  });

  it("is found where FEED_MODEL_DIR says, or where the image says when that is empty, and nowhere otherwise", () => {
    const before = [process.env.FEED_MODEL_DIR, process.env.FEED_IMAGE_MODEL_DIR];
    const found = (own: string | undefined, image: string | undefined) => {
      for (const [name, value] of [
        ["FEED_MODEL_DIR", own],
        ["FEED_IMAGE_MODEL_DIR", image],
      ] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      return modelAt()?.name ?? null;
    };
    try {
      expect(found(undefined, undefined)).toBeNull();
      expect(found(DIR, undefined)).toBe("all-MiniLM-L6-v2-q8");
      // A compose file passes the variable through empty when it is not set: the image's own stands.
      expect(found("", DIR)).toBe("all-MiniLM-L6-v2-q8");
      expect(found("  ", undefined)).toBeNull();
      // The owner's choice comes first, even when there is nothing there.
      expect(found(fromRoot("tests/fixtures"), DIR)).toBeNull();
    } finally {
      found(before[0], before[1]);
    }
  });

  it("gives each text a vector of length one, the same each time, whatever it is batched with", async () => {
    const [alone] = await model.embed(["The harbour was grey and very still this morning."]);
    const batch = await model.embed([
      "Short.",
      "The harbour was grey and very still this morning.",
      "x ".repeat(2000),
    ]);
    expect(alone).toHaveLength(384);
    for (const vector of [alone!, ...batch]) expect(dot(vector, vector)).toBeCloseTo(1, 4);
    // A thought's vector is its own: what it is read beside changes nothing.
    expect(Array.from(batch[1]!)).toEqual(Array.from(alone!));
    expect(await model.embed([])).toEqual([]);
  });

  it("puts thoughts that mean alike nearer than thoughts that do not", async () => {
    const [cat, kitten, stocks] = await model.embed([
      "A cat sits on the mat",
      "A kitten is resting on a rug",
      "Stock markets fell sharply today",
    ]);
    expect(dot(cat!, kitten!)).toBeGreaterThan(0.5);
    expect(dot(cat!, stocks!)).toBeLessThan(0.2);
  });

  it(`finds a thought's own kind on the labelled fixture: recall@10 of at least ${RECALL_AT_10}`, async () => {
    const { thoughts } = fixture;
    const vectors: Float32Array[] = [];
    for (let i = 0; i < thoughts.length; i += 16)
      vectors.push(
        ...(await model.embed(thoughts.slice(i, i + 16).map((thought) => thought.text))),
      );
    const recall = (rows: number[]) => {
      let sum = 0;
      for (const q of rows) {
        const nearest = thoughts
          .map((_, j) => ({ j, near: j === q ? -2 : dot(vectors[q]!, vectors[j]!) }))
          .sort((a, b) => b.near - a.near)
          .slice(0, 10);
        const same = thoughts.filter((t, j) => j !== q && t.theme === thoughts[q]!.theme).length;
        sum +=
          nearest.filter(({ j }) => thoughts[j]!.theme === thoughts[q]!.theme).length /
          Math.min(10, same);
      }
      return sum / rows.length;
    };
    const all = thoughts.map((_, i) => i);
    const measured = {
      recallAt10: recall(all),
      recallAt10English: recall(all.filter((i) => thoughts[i]!.lang === "en")),
      recallAt10OtherLanguages: recall(all.filter((i) => thoughts[i]!.lang !== "en")),
    };
    record(measured);
    // Twelve themes: by chance it would be under a tenth.
    expect(measured.recallAt10).toBeGreaterThanOrEqual(RECALL_AT_10);
  });

  it("reads fast enough at half the processor to read 200,000 thoughts in a night", async () => {
    const thoughts: ToRead[] = Array.from({ length: 640 }, (_, n) => ({
      id: String(n),
      user_id: "u",
      body: fixture.thoughts[n % fixture.thoughts.length]!.text,
      place: n % 3 === 0 ? "The harbour" : null,
      revision: 1,
    }));
    const done = new Set<string>();
    const db: MeaningDb = {
      on: async () => true,
      waiting: async (_model, limit) => thoughts.filter((t) => !done.has(t.id)).slice(0, limit),
      store: async (rows) => rows.forEach((row) => done.add(row.thought_id)),
    };
    const began = performance.now();
    const result = await readThoughts(
      db,
      { name: model.manifest.name, load: async () => model },
      {
        now: () => performance.now(),
        wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      },
      { batch: 32, cpu: 0.5, budgetMs: 120_000 },
    );
    const seconds = (performance.now() - began) / 1000;
    expect(result).toMatchObject({ read: 640, more: false });
    // It rested about as long as it worked.
    expect(result!.restedMs).toBeGreaterThan(result!.workedMs * 0.8);
    const perSecond = 640 / seconds;
    record({
      thoughtsPerSecondAtHalf: Math.round(perSecond),
      threads: 2,
      processors: os.cpus().length,
    });
    // With room to spare: a machine a fifth as fast would still be done by morning.
    expect(perSecond).toBeGreaterThan(NIGHT_PER_SECOND * 5);
  }, 120_000);
});

/** What was measured, for the pull request and the spec. */
function record(values: Record<string, number>): void {
  const file = fromRoot("tests/test-results/meaning.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  let before: Record<string, number> = {};
  try {
    before = JSON.parse(readFileSync(file, "utf8")) as Record<string, number>;
  } catch {
    // The first to be written.
  }
  const rounded = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, Math.round(value * 1000) / 1000]),
  );
  writeFileSync(file, `${JSON.stringify({ ...before, ...rounded }, null, 2)}\n`);
}
