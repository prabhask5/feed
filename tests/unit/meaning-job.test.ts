// The meaning job's rules (spec 14), with a pretend model and a pretend database: off means
// no model at all; a thought is read once; an edit is read again; and the job rests so as to
// keep to its share of the processor.
import { describe, expect, it } from "vitest";
import {
  type Embedder,
  forgetAtlas,
  type KeptAtlas,
  type Layout,
  type MapDb,
  mapThoughts,
  type MeaningDb,
  readThoughts,
  textOf,
  type ToRead,
} from "@web/lib/server/meaning/job.ts";

function world(thoughts: ToRead[], on = true) {
  const kept = new Map<string, { model: string; revision: number }>();
  const w = {
    now: 0,
    loads: 0,
    embedded: [] as string[][],
    waits: [] as number[],
    on,
    kept,
    costMs: 100,
  };
  const db: MeaningDb = {
    on: async () => w.on,
    waiting: async (model, limit) =>
      thoughts
        .filter((t) => {
          const have = kept.get(t.id);
          return (
            t.body.trim() !== "" &&
            (!have || have.revision !== t.revision || (model !== "" && have.model !== model))
          );
        })
        .slice(0, limit),
    store: async (rows) => {
      for (const row of rows) {
        expect(row.embedding).toBeInstanceOf(Float32Array);
        kept.set(row.thought_id, { model: row.model, revision: row.revision });
      }
    },
  };
  const embedder: Embedder = {
    embed: async (texts) => {
      w.embedded.push(texts);
      w.now += w.costMs;
      return texts.map(() => new Float32Array(384));
    },
  };
  const run = (name = "model-a", options = { batch: 2, cpu: 0.5, budgetMs: 60_000 }) =>
    readThoughts(
      db,
      {
        name,
        load: async () => {
          w.loads++;
          return embedder;
        },
      },
      { now: () => w.now, wait: async (ms) => void (w.waits.push(ms), (w.now += ms)) },
      options,
    );
  return { w, run };
}
const thought = (n: number, over: Partial<ToRead> = {}): ToRead => ({
  id: `t${n}`,
  user_id: "u",
  body: `Thought ${n}.`,
  place: null,
  revision: 1,
  ...over,
});

describe("the meaning job", () => {
  it("with meaning off loads no model and reads nothing", async () => {
    const { w, run } = world([thought(1)], false);
    expect(await run()).toBeNull();
    expect([w.loads, w.embedded.length, w.kept.size]).toEqual([0, 0, 0]);
  });

  it("with nothing to read loads no model either", async () => {
    const { w, run } = world([thought(1, { body: "  " })]);
    expect(await run()).toEqual({ read: 0, more: false, workedMs: 0, restedMs: 0 });
    expect(w.loads).toBe(0);
  });

  it("reads each thought once, a batch at a time, with the place it was written at", async () => {
    const { w, run } = world([thought(1), thought(2, { place: "The harbour" }), thought(3)]);
    expect(await run()).toMatchObject({ read: 3, more: false });
    expect(w.embedded).toEqual([["Thought 1.", "Thought 2.\n(The harbour)"], ["Thought 3."]]);
    expect(textOf({ body: "A.", place: null })).toBe("A.");
    // Again: nothing, and the model is not even asked for.
    w.loads = 0;
    expect(await run()).toMatchObject({ read: 0, more: false });
    expect([w.loads, w.embedded.length]).toEqual([0, 2]);
  });

  it("reads an edited thought again, and everything again for another model", async () => {
    const thoughts = [thought(1), thought(2)];
    const { w, run } = world(thoughts);
    await run();
    thoughts[1] = thought(2, { body: "Thought 2, said better.", revision: 2 });
    expect(await run()).toMatchObject({ read: 1 });
    expect(w.embedded.at(-1)).toEqual(["Thought 2, said better."]);
    expect(w.kept.get("t2")).toEqual({ model: "model-a", revision: 2 });
    // Another model: everything it has not read is work, and the old readings are replaced.
    w.embedded.length = 0;
    expect(await run("model-b")).toMatchObject({ read: 2 });
    expect([...w.kept.values()].every((row) => row.model === "model-b")).toBe(true);
  });

  it("rests after each batch for as long as its share says, and stops when its time is up", async () => {
    const many = Array.from({ length: 10 }, (_, n) => thought(n));
    const half = world(many);
    expect(await half.run("model-a", { batch: 2, cpu: 0.5, budgetMs: 60_000 })).toEqual({
      read: 10,
      more: false,
      workedMs: 500,
      restedMs: 500,
    });
    expect(half.w.waits).toEqual([100, 100, 100, 100, 100]);
    // A quarter of the processor: three times as long resting as working.
    const quarter = world(many);
    expect(await quarter.run("model-a", { batch: 2, cpu: 0.25, budgetMs: 60_000 })).toMatchObject({
      workedMs: 500,
      restedMs: 1500,
    });
    // All of it: no rest.
    const all = world(many);
    expect(await all.run("model-a", { batch: 2, cpu: 1, budgetMs: 60_000 })).toMatchObject({
      restedMs: 0,
    });
    // A run's time is up after two batches (100 working, 100 resting, 100 working): the next run goes on.
    const short = world(many);
    expect(await short.run("model-a", { batch: 2, cpu: 0.5, budgetMs: 350 })).toMatchObject({
      read: 4,
      more: true,
    });
    expect(await short.run("model-a", { batch: 2, cpu: 0.5, budgetMs: 60_000 })).toMatchObject({
      read: 6,
      more: false,
    });
  });

  it("says more is waiting when there is no model to read it with", async () => {
    const { w } = world([thought(1)]);
    const db: MeaningDb = {
      on: async () => true,
      waiting: async () => [thought(1)],
      store: async () => {},
    };
    expect(
      await readThoughts(
        db,
        { name: "model-a", load: async () => null },
        { now: () => 0, wait: async () => {} },
      ),
    ).toEqual({ read: 0, more: true, workedMs: 0, restedMs: 0 });
    expect(w.loads).toBe(0);
  });
});

describe("the map job", () => {
  const vector = (n: number) => Float32Array.from({ length: 4 }, (_, d) => (d === n % 4 ? 1 : 0));
  function sheet(count: number) {
    const w = {
      now: 0,
      owner: "u" as string | null,
      embedded: new Map<string, { vector: Float32Array; at?: string; x?: number }>(),
      atlas: null as KeptAtlas | null,
      fits: 0,
      asked: [] as string[],
    };
    for (let n = 0; n < count; n++)
      w.embedded.set(`t${String(n).padStart(4, "0")}`, { vector: vector(n) });
    const db: MapDb = {
      owner: async () => w.owner,
      embedded: async () => w.embedded.size,
      atlas: async () => w.atlas,
      keepAtlas: async (_owner, atlas) => (w.atlas = { ...atlas, fittedAt: `fit-${++w.fits}` }),
      sample: async (_owner, limit) =>
        [...w.embedded].slice(0, limit).map(([id, row]) => ({ id, vector: row.vector })),
      vectors: async (ids) => {
        w.asked.push(`vectors:${ids.length}`);
        return ids.flatMap((id) =>
          w.embedded.has(id) ? [{ id, vector: w.embedded.get(id)!.vector }] : [],
        );
      },
      unplaced: async (_owner, since, limit) =>
        [...w.embedded]
          .filter(([, row]) => row.at !== since)
          .slice(0, limit)
          .map(([id, row]) => ({ id, vector: row.vector })),
      put: async (rows) => {
        for (const row of rows)
          Object.assign(w.embedded.get(row.id)!, { at: w.atlas!.fittedAt, x: row.x });
        w.now += 10;
      },
    };
    const layout: Layout = {
      size: 3,
      fit: async (sample) => sample.map((each, i) => ({ ...each, x: i, y: 0 })),
      // Where the sample's first thought of the same kind is.
      place: (atlas, v) => [
        atlas.find((point) => point.vector.every((x, d) => x === v[d]))?.x ?? -1,
        0,
      ],
    };
    const run = (model = "model-a", options = { batch: 2, cpu: 0.5, budgetMs: 60_000 }) =>
      mapThoughts(
        db,
        layout,
        model,
        { now: () => w.now, wait: async (ms) => void (w.now += ms) },
        options,
      );
    return { w, run };
  }

  it("does nothing while meaning is off or nothing has been read", async () => {
    const off = sheet(5);
    off.w.owner = null;
    expect(await off.run()).toBeNull();
    expect(await sheet(0).run()).toEqual({ fitted: false, placed: 0, more: false });
  });

  it("lays the sheet out once, puts every thought on it, and then only what is new", async () => {
    forgetAtlas();
    const { w, run } = sheet(8);
    expect(await run()).toEqual({ fitted: true, placed: 8, more: false });
    expect(w.atlas).toMatchObject({ model: "model-a", thoughts: 8, fittedAt: "fit-1" });
    expect(w.atlas!.points).toEqual([
      { id: "t0000", x: 0, y: 0 },
      { id: "t0001", x: 1, y: 0 },
      { id: "t0002", x: 2, y: 0 },
    ]);
    // Each thought is where the sample's thought of its kind is; the fourth kind has none.
    expect([...w.embedded.values()].map((row) => row.x)).toEqual([0, 1, 2, -1, 0, 1, 2, -1]);
    expect(await run()).toEqual({ fitted: false, placed: 0, more: false });
    // A new thought, and one read again: placed, on the same sheet.
    w.embedded.set("t0100", { vector: vector(1) });
    w.embedded.get("t0002")!.at = undefined;
    expect(await run()).toEqual({ fitted: false, placed: 2, more: false });
    expect(w.fits).toBe(1);
    expect(w.embedded.get("t0100")!.x).toBe(1);
  });

  it("lays it out again when twice as many thoughts have been read, or by another model, and places everything again", async () => {
    forgetAtlas();
    const { w, run } = sheet(4);
    await run();
    for (let n = 4; n < 7; n++)
      w.embedded.set(`t${String(n).padStart(4, "0")}`, { vector: vector(n) });
    expect(await run()).toEqual({ fitted: false, placed: 3, more: false });
    w.embedded.set("t0007", { vector: vector(7) });
    expect(await run()).toEqual({ fitted: true, placed: 8, more: false });
    expect(w.atlas).toMatchObject({ thoughts: 8, fittedAt: "fit-2" });
    expect(await run("model-b")).toEqual({ fitted: true, placed: 8, more: false });
    expect(w.atlas).toMatchObject({ model: "model-b", fittedAt: "fit-3" });
  });

  it("reads the atlas's vectors back after a restart, and stops when its time is up", async () => {
    forgetAtlas();
    const { w, run } = sheet(1200);
    // Two batches of five hundred fit in the time: 10 working and 10 resting each.
    expect(await run("model-a", { batch: 2, cpu: 0.5, budgetMs: 35 })).toEqual({
      fitted: true,
      placed: 1000,
      more: true,
    });
    expect(w.asked).toEqual([]);
    forgetAtlas();
    expect(await run()).toEqual({ fitted: false, placed: 200, more: false });
    expect(w.asked).toEqual(["vectors:3"]);
    expect(w.fits).toBe(1);
  });
});
