// The meaning job's rules (spec 14), with a pretend model and a pretend database: off means
// no model at all; a thought is read once; an edit is read again; and the job rests so as to
// keep to its share of the processor.
import { describe, expect, it } from "vitest";
import {
  type Embedder,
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
