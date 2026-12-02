// Meaning in the database (spec 14): what is waiting to be read, the nearest by meaning, and
// who may see what. The vectors here are made by hand, so that "near" is known; the model
// itself is tested in tests/model.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mapDb, meaningDb } from "@web/lib/server/meaning/index.ts";
import {
  forgetAtlas,
  type Layout,
  mapThoughts,
  readThoughts,
} from "@web/lib/server/meaning/job.ts";
import { adminClient } from "@web/lib/server/supabase.ts";
import { stack } from "../support/journal.ts";
import { asUser, available, createUser, dropUser, insertThought, open } from "./support/helpers.ts";

/** A vector of 384 that points mostly along one axis, and a little along another. */
const along = (axis: number, lean = 0, by = 0): Float32Array => {
  const v = new Float32Array(384);
  v[axis] = 1;
  if (by) v[lean] = by;
  const norm = Math.hypot(1, by);
  return v.map((x) => x / norm);
};
const text = (v: Float32Array) => `[${Array.from(v).join(",")}]`;

describe.skipIf(!available)("meaning and the database", () => {
  let db: pg.Client;
  let owner: string;
  let other: string;
  const { url, serviceRoleKey } = stack();
  const rows = meaningDb(adminClient({ supabaseUrl: url, supabaseServiceRoleKey: serviceRoleKey }));
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    db = await open();
    await db.query("truncate fd_thoughts, fd_places, fd_settings cascade");
    [owner, other] = [await createUser(db), await createUser(db)];
    await asUser(db, owner, async (q) => {
      const place = (
        await q<{ id: string }>(
          "insert into fd_places (id, name, lat, lng) values (gen_random_uuid(), 'The harbour', 1, 1) returning id",
        )
      )[0]!.id;
      ids.sea = await insertThought(q, {
        body: "The harbour was grey.",
        written_at: "2026-01-01T10:00:00Z",
        place_id: place,
      });
      ids.ferry = await insertThought(q, {
        body: "The ferry was late.",
        written_at: "2026-01-02T10:00:00Z",
      });
      ids.sameDay = await insertThought(q, {
        body: "Gulls, the same day.",
        written_at: "2026-01-01T11:00:00Z",
      });
      ids.bread = await insertThought(q, {
        body: "The bread rose.",
        written_at: "2026-01-03T10:00:00Z",
      });
      ids.trashed = await insertThought(q, {
        body: "A boat, thrown away.",
        written_at: "2026-01-04T10:00:00Z",
      });
      const sketch = (
        await q<{ id: string }>(
          "insert into fd_sketches (id, data, aspect) values (gen_random_uuid(), '1;', 'square') returning id",
        )
      )[0]!.id;
      ids.sketch = await insertThought(q, {
        body: "",
        written_at: "2026-01-05T10:00:00Z",
        sketch_id: sketch,
      });
    });
    await asUser(db, other, async (q) => {
      ids.theirs = await insertThought(q, {
        body: "Somebody else's sea.",
        written_at: "2026-01-06T10:00:00Z",
      });
    });
  });
  afterAll(async () => {
    await db.query("truncate fd_thoughts, fd_places, fd_settings cascade");
    await dropUser(db, owner);
    await dropUser(db, other);
    await db.end();
  });

  it("has pgvector, the table and its index (migration 0009)", async () => {
    expect(
      (await db.query("select extname from pg_extension where extname = 'vector'")).rows,
    ).toHaveLength(1);
    expect(
      (await db.query("select indexdef from pg_indexes where indexname = 'fd_embeddings_near_idx'"))
        .rows[0].indexdef,
    ).toContain("hnsw");
    expect(await rows.ready()).toBe(true);
  });

  it("is off until the owner says, and then reads every thought with words once, with its place", async () => {
    const read: string[] = [];
    const vectors: Record<string, Float32Array> = {
      "The harbour was grey.\n(The harbour)": along(0),
      "The ferry was late.": along(0, 1, 0.2),
      "Gulls, the same day.": along(0, 1, 0.1),
      "The bread rose.": along(5),
      "A boat, thrown away.": along(0, 1, 0.05),
      "Somebody else's sea.": along(0, 1, 0.01),
    };
    const model = {
      name: "by-hand",
      load: async () => ({
        embed: async (texts: string[]) =>
          texts.map((each) => {
            read.push(each);
            return vectors[each] ?? along(100);
          }),
      }),
    };
    const clock = { now: () => 0, wait: async () => {} };
    expect(await readThoughts(rows, model, clock)).toBeNull();
    expect(read).toEqual([]);
    await asUser(db, owner, (q) =>
      q("select public.fd_apply_ops($1::jsonb)", [
        JSON.stringify([
          { op_id: crypto.randomUUID(), kind: "settings.set", changes: { meaning: true } },
        ]),
      ]),
    );
    expect(await rows.on()).toBe(true);
    expect(await readThoughts(rows, model, clock)).toMatchObject({ read: 6, more: false });
    // Not the sketch with no words; the place is read with the thought written there.
    expect(read.sort()).toEqual(Object.keys(vectors).sort());
    expect(await readThoughts(rows, model, clock)).toMatchObject({ read: 0 });
    expect(
      (
        await db.query(
          "select model, revision, vector_dims(embedding) as dims from fd_embeddings where thought_id = $1",
          [ids.sea],
        )
      ).rows,
    ).toEqual([{ model: "by-hand", revision: 1, dims: 384 }]);
  });

  it("reads an edited thought again, and forgets a purged one", async () => {
    await asUser(db, owner, (q) =>
      q("select public.fd_apply_ops($1::jsonb)", [
        JSON.stringify([
          {
            op_id: crypto.randomUUID(),
            kind: "thought.edit",
            id: ids.bread,
            base_revision: 1,
            changes: { body: "The bread rose, at last." },
          },
        ]),
      ]),
    );
    const todo = await rows.waiting("by-hand", 10);
    expect(todo.map((t) => [t.id, t.body, t.revision])).toEqual([
      [ids.bread, "The bread rose, at last.", 2],
    ]);
    await rows.store([
      {
        thought_id: ids.bread!,
        user_id: owner,
        model: "by-hand",
        revision: 2,
        embedding: along(5),
      },
    ]);
    expect(await rows.waiting("by-hand", 10)).toEqual([]);
    // Another model has everything to read.
    expect(await rows.waiting("another", 10)).toHaveLength(6);
    // In the trash it is not work; gone for good, its embedding goes with it.
    await db.query("update fd_thoughts set deleted_at = now() where id = $1", [ids.trashed]);
    expect((await rows.waiting("another", 10)).map((t) => t.id)).not.toContain(ids.trashed);
    await db.query("delete from fd_thoughts where id = $1", [ids.trashed]);
    expect(
      (await db.query("select 1 from fd_embeddings where thought_id = $1", [ids.trashed])).rows,
    ).toEqual([]);
  });

  it("finds the nearest by meaning: from other days, the owner's own, nearest first", async () => {
    await asUser(db, owner, async (q) => {
      const near = await q<{ id: string; distance: number }>(
        "select * from public.fd_related($1, 8)",
        [ids.sea],
      );
      // Not itself, not the thought of its own day, not somebody else's; the ferry before the bread.
      expect(near.map((row) => row.id)).toEqual([ids.ferry, ids.bread]);
      expect(near[0]!.distance).toBeLessThan(0.05);
      expect(near[1]!.distance).toBeCloseTo(1, 3);
      expect(await q("select * from public.fd_related($1, 8)", [ids.sketch])).toEqual([]);
      expect(await q("select * from public.fd_related($1, 8)", [ids.theirs])).toEqual([]);
      const found = await q<{ id: string }>(
        "select * from public.fd_search_meaning($1::vector, 2)",
        [
          // Mostly the bread, leaning a little towards the sea.
          text(along(5, 0, 0.3)),
        ],
      );
      expect(found.map((row) => row.id)).toEqual([ids.bread, ids.sea]);
      expect(await q("select public.fd_meaning_status() as s")).toEqual([
        { s: { thoughts: 4, embedded: 4 } },
      ]);
    });
    // The owner reads their embeddings and writes none; the job's list is not theirs to ask for.
    await expect(asUser(db, owner, (q) => q("delete from fd_embeddings"))).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      asUser(db, owner, (q) => q("select * from public.fd_meaning_todo('x', 1)")),
    ).rejects.toThrow(/permission denied/);
    await asUser(db, other, async (q) => {
      expect(await q("select thought_id from fd_embeddings")).toEqual([{ thought_id: ids.theirs }]);
      expect(await q("select * from public.fd_related($1, 8)", [ids.sea])).toEqual([]);
      expect(
        (
          await q<{ id: string }>("select * from public.fd_search_meaning($1::vector, 5)", [
            text(along(0)),
          ])
        ).map((r) => r.id),
      ).toEqual([ids.theirs]);
    });
  });
});

describe.skipIf(!available)("the constellation and the database", () => {
  let db: pg.Client;
  let owner: string;
  let other: string;
  const { url, serviceRoleKey } = stack();
  const admin = adminClient({ supabaseUrl: url, supabaseServiceRoleKey: serviceRoleKey });
  const rows = mapDb(admin);
  const ids: string[] = [];
  const clock = { now: () => 0, wait: async () => {} };
  // The sample is laid out in a row, in the order it came; a thought goes where the sample's nearest is.
  // (A sample as large as the journal is at first, so that which thoughts fall into it, which
  // goes by their ids, does not decide where any of them is put.)
  const pretend: Layout = {
    size: 6,
    fit: async (sample) => sample.map((each, i) => ({ ...each, x: i / 10, y: -i / 10 })),
    place: (atlas, vector) => {
      let best = atlas[0]!;
      for (const point of atlas)
        if (
          point.vector.reduce((sum, x, d) => sum + x * vector[d]!, 0) >
          best.vector.reduce((sum, x, d) => sum + x * vector[d]!, 0)
        )
          best = point;
      return [best.x, best.y];
    },
  };

  beforeAll(async () => {
    db = await open();
    await db.query("truncate fd_thoughts, fd_places, fd_settings, fd_map_atlas cascade");
    [owner, other] = [await createUser(db), await createUser(db)];
    forgetAtlas();
    await asUser(db, owner, async (q) => {
      for (let n = 0; n < 6; n++)
        ids.push(
          await insertThought(q, {
            body: `Thought ${n}.`,
            written_at: `2026-02-0${n + 1}T10:00:00Z`,
            tz: "Asia/Tokyo",
          }),
        );
    });
    await meaningDb(admin).store(
      ids.map((thought_id, n) => ({
        thought_id,
        user_id: owner,
        model: "by-hand",
        revision: 1,
        embedding: along(n % 3),
      })),
    );
  });
  afterAll(async () => {
    await db.query("truncate fd_thoughts, fd_places, fd_settings, fd_map_atlas cascade");
    await dropUser(db, owner);
    await dropUser(db, other);
    await db.end();
  });
  const sheet = () =>
    asUser(
      db,
      owner,
      async (q) =>
        (
          await q<{ page: [string, number, number, number][] }>(
            "select public.fd_map_page() as page",
          )
        )[0]!.page,
    );

  it("is not laid out while meaning is off", async () => {
    expect(await mapThoughts(rows, pretend, "by-hand", clock)).toBeNull();
    expect(await sheet()).toEqual([]);
  });

  it("is laid out once from a sample, every thought put on it, and given to its owner alone", async () => {
    await asUser(db, owner, (q) =>
      q("select public.fd_apply_ops($1::jsonb)", [
        JSON.stringify([
          { op_id: crypto.randomUUID(), kind: "settings.set", changes: { meaning: true } },
        ]),
      ]),
    );
    expect(await rows.owner()).toBe(owner);
    expect(await rows.embedded(owner)).toBe(6);
    // The sample is the same each time it is asked for.
    const sample = (await rows.sample(owner, 3)).map((each) => each.id);
    expect((await rows.sample(owner, 3)).map((each) => each.id)).toEqual(sample);
    expect(sample).toHaveLength(3);

    expect(await mapThoughts(rows, pretend, "by-hand", clock)).toEqual({
      fitted: true,
      placed: 6,
      more: false,
    });
    const atlas = await rows.atlas(owner);
    expect(atlas).toMatchObject({ model: "by-hand", thoughts: 6 });
    // The atlas is the sample the job asked for: here, every thought, in the sample's own order.
    const whole = (await rows.sample(owner, 6)).map((each) => each.id);
    expect(whole.slice(0, 3)).toEqual(sample);
    expect([...whole].sort()).toEqual([...ids].sort());
    expect(atlas!.points.map((point) => point.id)).toEqual(whole);
    const page = await sheet();
    // Every thought, by id; where it is; and its day on its own calendar, counted from 1970.
    expect(page.map((row) => row[0])).toEqual([...ids].sort());
    const first = page.find((row) => row[0] === ids[0])!;
    expect(first[3]).toBe(Math.round((Date.UTC(2026, 1, 1) - Date.UTC(1970, 0, 1)) / 86_400_000));
    expect(page.every((row) => row[1] >= 0 && row[1] <= 0.5 && row[2] <= 0)).toBe(true);
    // Thoughts with the same vector are in the same place.
    const at = new Map(page.map((row) => [row[0], `${row[1]},${row[2]}`]));
    expect(at.get(ids[0]!)).toBe(at.get(ids[3]!));
    expect(at.get(ids[0]!)).not.toBe(at.get(ids[1]!));
    expect(
      await asUser(
        db,
        owner,
        async (q) =>
          (
            await q<{ s: { placed: number; fitted_at: string } }>(
              "select public.fd_map_status() as s",
            )
          )[0]!.s,
      ),
    ).toMatchObject({ placed: 6, fitted_at: expect.any(String) });
    // Nothing of it bumped a thought: no device is told that six thoughts changed.
    expect(
      (
        await db.query(
          "select count(*)::int as n from fd_thoughts where revision > 1 or map_x is not null",
        )
      ).rows[0].n,
    ).toBe(0);

    // Again: nothing to do. A page after the last id is empty; the trash is not on the sheet.
    expect(await mapThoughts(rows, pretend, "by-hand", clock)).toEqual({
      fitted: false,
      placed: 0,
      more: false,
    });
    expect(
      await asUser(
        db,
        owner,
        async (q) =>
          (
            await q<{ page: unknown[] }>("select public.fd_map_page($1, 10) as page", [
              [...ids].sort().at(-1),
            ])
          )[0]!.page,
      ),
    ).toEqual([]);
    await db.query("update fd_thoughts set deleted_at = now() where id = $1", [ids[5]]);
    expect((await sheet()).map((row) => row[0])).not.toContain(ids[5]);
    // Somebody else sees none of it, and the job's own functions are not theirs to call.
    expect(
      await asUser(
        db,
        other,
        async (q) => (await q<{ page: unknown[] }>("select public.fd_map_page() as page"))[0]!.page,
      ),
    ).toEqual([]);
    expect(await asUser(db, other, (q) => q("select * from fd_map_atlas"))).toEqual([]);
    await expect(
      asUser(db, owner, (q) => q("select public.fd_map_place('[]'::jsonb)")),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asUser(db, owner, (q) => q("select * from public.fd_map_sample($1, 3)", [owner])),
    ).rejects.toThrow(/permission denied/);
  });

  it("puts a thought read again back on the sheet, and lays the sheet out again when the journal has doubled", async () => {
    // Read again (an edit): its embedding is newer than its place.
    await meaningDb(admin).store([
      { thought_id: ids[1]!, user_id: owner, model: "by-hand", revision: 1, embedding: along(2) },
    ]);
    expect(await mapThoughts(rows, pretend, "by-hand", clock)).toEqual({
      fitted: false,
      placed: 1,
      more: false,
    });
    const before = (await rows.atlas(owner))!.fittedAt;
    await asUser(db, owner, async (q) => {
      for (let n = 6; n < 12; n++)
        ids.push(
          await insertThought(q, {
            body: `Thought ${n}.`,
            written_at: `2026-03-${n + 1}T10:00:00Z`,
          }),
        );
    });
    await meaningDb(admin).store(
      ids.slice(6).map((thought_id, n) => ({
        thought_id,
        user_id: owner,
        model: "by-hand",
        revision: 1,
        embedding: along(n % 3),
      })),
    );
    // Twelve read, six when it was laid out: laid out again, and every thought placed again.
    expect(await mapThoughts(rows, pretend, "by-hand", clock)).toEqual({
      fitted: true,
      placed: 12,
      more: false,
    });
    expect((await rows.atlas(owner))!.fittedAt).not.toBe(before);
    expect(await sheet()).toHaveLength(11);
  });
});
