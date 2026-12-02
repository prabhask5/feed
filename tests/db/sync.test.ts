// Sync in the database (spec 06): a device's operations apply exactly once, and a device
// that pulls gets every row, once, in order.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asUser,
  available,
  createUser,
  dropUser,
  insertThought,
  open,
  type Q,
} from "./support/helpers.ts";

type Result = {
  op_id: string;
  status: "applied" | "replayed" | "refused";
  code?: string;
  message?: string;
};

const apply = async (q: Q, ops: Record<string, unknown>[]): Promise<Result[]> =>
  (
    await q<{ results: Result[] }>("select public.fd_apply_ops($1::jsonb) as results", [
      JSON.stringify(ops),
    ])
  )[0]!.results;
const row = async (q: Q, id: string) =>
  (
    await q(
      "select body, revision, pinned, deleted_at is not null as deleted, edit_conflict, seq, updated_at from fd_thoughts where id = $1",
      [id],
    )
  )[0];
/** The seq of the last card of the built-in deck (migration 0007): everything a test makes comes after it. */
const afterDeck = async (db: pg.Client) =>
  Number(
    (await db.query("select coalesce(max(seq), 0) as seq from fd_prompts where is_builtin")).rows[0]
      .seq,
  );
const create = (over: Record<string, unknown> = {}) => {
  const id = randomUUID();
  return {
    op_id: randomUUID(),
    kind: "thought.create",
    thought: {
      id,
      body: "A thought.",
      written_at: "2026-05-03T14:50:00Z",
      tz: "Asia/Tokyo",
      ...over,
    },
  };
};

describe.skipIf(!available)("applying a device's operations", () => {
  let db: pg.Client;
  let owner: string;
  let other: string;
  beforeAll(async () => {
    db = await open();
    owner = await createUser(db);
    other = await createUser(db);
  });
  afterAll(async () => {
    await dropUser(db, owner);
    await dropUser(db, other);
    await db.end();
  });

  // Each kind of operation, sent twice: the second time is answered `replayed` and the
  // thought is as the first left it, to its seq and the moment it was last changed.
  const KINDS: [string, (id: string) => Record<string, unknown>, Record<string, unknown>][] = [
    [
      "thought.edit",
      (id) => ({ id, base_revision: 1, changes: { body: "Edited." } }),
      { body: "Edited.", revision: 2 },
    ],
    ["thought.delete", (id) => ({ id }), { deleted: true, revision: 1 }],
    ["thought.pin", (id) => ({ id, pinned: true }), { pinned: true, revision: 1 }],
  ];
  it.each(KINDS)("%s applies once, however often it is sent", async (kind, body, expected) => {
    const made = create();
    const id = made.thought.id;
    const op = { op_id: randomUUID(), kind, ...body(id) };
    const first = await asUser(db, owner, (q) => apply(q, [made, op]));
    expect(first.map((r) => r.status)).toEqual(["applied", "applied"]);
    const after = await asUser(db, owner, (q) => row(q, id));
    expect(after).toMatchObject(expected);

    const again = await asUser(db, owner, (q) => apply(q, [made, op, op]));
    expect(again.map((r) => r.status)).toEqual(["replayed", "replayed", "replayed"]);
    expect(await asUser(db, owner, (q) => row(q, id))).toEqual(after);
    const revisions = await asUser(db, owner, (q) =>
      q("select revision from fd_thought_revisions where thought_id = $1", [id]),
    );
    expect(revisions.length).toBe(kind === "thought.edit" ? 1 : 0);
  });

  it("thought.restore and thought.create apply once too", async () => {
    const made = create();
    const id = made.thought.id;
    const gone = { op_id: randomUUID(), kind: "thought.delete", id };
    const back = { op_id: randomUUID(), kind: "thought.restore", id };
    await asUser(db, owner, (q) => apply(q, [made, gone, back]));
    const after = await asUser(db, owner, (q) => row(q, id));
    expect(after).toMatchObject({ deleted: false });
    // The delete, sent again after the restore, does not delete again.
    expect(
      (await asUser(db, owner, (q) => apply(q, [gone, back, made]))).map((r) => r.status),
    ).toEqual(["replayed", "replayed", "replayed"]);
    expect(await asUser(db, owner, (q) => row(q, id))).toEqual(after);
    // The same thought under another operation's name: the id is there, so nothing is written.
    const twin = {
      ...made,
      op_id: randomUUID(),
      thought: { ...made.thought, body: "Another body." },
    };
    expect((await asUser(db, owner, (q) => apply(q, [twin])))[0]!.status).toBe("applied");
    expect(await asUser(db, owner, (q) => row(q, id))).toEqual(after);
  });

  it("an edit made on a version since replaced still applies, keeps both, and marks the thought", async () => {
    const made = create({ body: "As first written." });
    const id = made.thought.id;
    await asUser(db, owner, (q) => apply(q, [made]));
    // Two devices, each editing revision 1 without having heard of the other.
    const phone = {
      op_id: randomUUID(),
      kind: "thought.edit",
      id,
      base_revision: 1,
      changes: { body: "The phone's words." },
    };
    const desk = {
      op_id: randomUUID(),
      kind: "thought.edit",
      id,
      base_revision: 1,
      changes: { body: "The desk's words." },
    };
    await asUser(db, owner, (q) => apply(q, [phone]));
    expect(await asUser(db, owner, (q) => row(q, id))).toMatchObject({
      edit_conflict: false,
      revision: 2,
    });
    await asUser(db, owner, (q) => apply(q, [desk]));
    expect(await asUser(db, owner, (q) => row(q, id))).toMatchObject({
      body: "The desk's words.",
      edit_conflict: true,
      revision: 3,
    });
    const kept = await asUser(db, owner, (q) =>
      q("select revision, body from fd_thought_revisions where thought_id = $1 order by revision", [
        id,
      ]),
    );
    expect(kept).toEqual([
      { revision: 1, body: "As first written." },
      { revision: 2, body: "The phone's words." },
    ]);
    // A delete of a thought edited elsewhere still deletes.
    await asUser(db, owner, (q) => apply(q, [{ op_id: randomUUID(), kind: "thought.delete", id }]));
    expect(await asUser(db, owner, (q) => row(q, id))).toMatchObject({
      deleted: true,
      body: "The desk's words.",
    });
  });

  it("an operation the database refuses is answered with the reason, undone by itself, and the rest apply", async () => {
    const good = create();
    const nowhere = create({ tz: "Mars/Olympus" });
    const empty = create({ body: "   " });
    const missing = {
      op_id: randomUUID(),
      kind: "thought.edit",
      id: randomUUID(),
      base_revision: 1,
      changes: { body: "x" },
    };
    const unknown = { op_id: randomUUID(), kind: "thought.fold", id: good.thought.id };
    const last = create();
    const results = await asUser(db, owner, (q) =>
      apply(q, [good, nowhere, empty, missing, unknown, last]),
    );
    expect(results.map((r) => r.status)).toEqual([
      "applied",
      "refused",
      "refused",
      "refused",
      "refused",
      "applied",
    ]);
    expect(results[1]).toMatchObject({ code: "22023", message: "Unknown time zone: Mars/Olympus" });
    expect(results[2]).toMatchObject({ code: "23514" });
    expect(results[3]).toMatchObject({ code: "P0002", message: "There is no such thought" });
    expect(results[4]!.message).toBe("Unknown operation: thought.fold");
    const there = await asUser(db, owner, (q) =>
      q("select id from fd_thoughts where id = any($1)", [
        [good, nowhere, empty, last].map((op) => op.thought.id),
      ]),
    );
    expect(there.map((r) => r.id).sort()).toEqual([good.thought.id, last.thought.id].sort());
    // A refusal is not remembered as applied: sent again it is refused again, not `replayed`.
    expect((await asUser(db, owner, (q) => apply(q, [nowhere])))[0]!.status).toBe("refused");
  });

  it("acts on nobody else's thoughts, and takes no more than a hundred at a time", async () => {
    const id = await asUser(db, other, (q) => insertThought(q, { body: "Theirs." }));
    const results = await asUser(db, owner, (q) =>
      apply(q, [
        {
          op_id: randomUUID(),
          kind: "thought.edit",
          id,
          base_revision: 1,
          changes: { body: "Mine now." },
        },
        { op_id: randomUUID(), kind: "thought.delete", id },
      ]),
    );
    expect(results.map((r) => r.status)).toEqual(["refused", "refused"]);
    expect(await asUser(db, other, (q) => row(q, id))).toMatchObject({
      body: "Theirs.",
      deleted: false,
    });
    await expect(
      asUser(db, owner, (q) =>
        apply(
          q,
          Array.from({ length: 101 }, () => create()),
        ),
      ),
    ).rejects.toThrow(/At most 100/);
    await expect(asUser(db, null, (q) => apply(q, [create()]))).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe.skipIf(!available)("pulling", () => {
  let db: pg.Client;
  let owner: string;
  let other: string;
  beforeAll(async () => {
    db = await open();
    owner = await createUser(db);
    other = await createUser(db);
  });
  afterAll(async () => {
    await dropUser(db, owner);
    await dropUser(db, other);
    await db.end();
  });

  type Page = {
    seq: number;
    more: boolean;
    thoughts?: Record<string, unknown>[];
    sketches?: Record<string, unknown>[];
    places?: Record<string, unknown>[];
    prompts?: unknown[];
    settings?: unknown[];
    tombstones?: { table: string; id: string }[];
  };
  const pull = async (q: Q, since: number, lim: number) =>
    (await q<{ page: Page }>("select public.fd_pull($1, $2) as page", [since, lim]))[0]!.page;

  it("by seq: every row of every kind, once, in the order it changed, a page at a time", async () => {
    const ids: string[] = [];
    const place = randomUUID();
    const sketch = randomUUID();
    await asUser(db, other, (q) => insertThought(q, { body: "Somebody else's." }));
    await asUser(db, owner, async (q) => {
      for (let i = 0; i < 7; i++) ids.push(await insertThought(q, { body: `Thought ${i}. #tag` }));
      await q(
        "insert into fd_places (id, name, lat, lng) values ($1, 'Ichijoji, Kyoto', 35.04, 135.79)",
        [place],
      );
      await q("insert into fd_sketches (id, data) values ($1, '1strokes')", [sketch]);
      await q("insert into fd_settings (theme) values ('night')");
    });
    await asUser(db, owner, (q) =>
      q("update fd_thoughts set pinned = true where id = $1", [ids[0]]),
    );
    await asUser(db, owner, (q) => q("delete from fd_thoughts where id = $1", [ids[1]]));

    const seen: { kind: string; id: string; seq: number }[] = [];
    // From after the built-in deck of prompts, which a device has whole from its first sync.
    let cursor = await afterDeck(db);
    for (let pages = 0; ; pages++) {
      const page = await asUser(db, owner, (q) => pull(q, cursor, 3));
      for (const t of page.thoughts ?? [])
        seen.push({ kind: "thought", id: t.id as string, seq: Number(t.seq) });
      for (const s of page.sketches ?? []) {
        seen.push({ kind: "sketch", id: s.id as string, seq: Number(s.seq) });
        // The strokes are not in the pull.
        expect(Object.keys(s).sort()).toEqual(["aspect", "id", "seq", "updated_at"]);
      }
      for (const p of page.places ?? [])
        seen.push({ kind: "place", id: p.id as string, seq: Number(p.seq) });
      for (const d of page.tombstones ?? [])
        seen.push({ kind: `gone:${d.table}`, id: d.id, seq: 0 });
      expect(Number(page.seq)).toBeGreaterThanOrEqual(cursor);
      cursor = Number(page.seq);
      if (!page.more) break;
      expect(pages).toBeLessThan(20);
    }
    const thoughts = seen.filter((s) => s.kind === "thought");
    // Six thoughts are left; each is there once, as it now is; the pinned one last, since it changed last.
    expect(thoughts.map((t) => t.id).sort()).toEqual(ids.filter((id) => id !== ids[1]).sort());
    expect(thoughts.at(-1)!.id).toBe(ids[0]);
    expect(thoughts.map((t) => t.seq)).toEqual(
      thoughts.map((t) => t.seq).toSorted((a, b) => a - b),
    );
    expect(seen.filter((s) => s.kind === "place").map((s) => s.id)).toEqual([place]);
    expect(seen.filter((s) => s.kind === "sketch").map((s) => s.id)).toEqual([sketch]);
    expect(seen.filter((s) => s.kind === "gone:fd_thoughts").map((s) => s.id)).toEqual([ids[1]]);

    // Nothing more until something changes, and then only that.
    expect(await asUser(db, owner, (q) => pull(q, cursor, 100))).toEqual({
      seq: cursor,
      more: false,
    });
    await asUser(db, owner, (q) =>
      q("update fd_thoughts set body = 'Changed.' where id = $1", [ids[3]]),
    );
    const next = await asUser(db, owner, (q) => pull(q, cursor, 100));
    expect(next.thoughts!.map((t) => [t.id, t.body, t.revision, t.local_date, t.tags])).toEqual([
      [ids[3], "Changed.", 2, "2026-05-03", []],
    ]);
    expect(Object.keys(next.thoughts![0]!)).not.toContain("search");
    expect(Object.keys(next.thoughts![0]!)).not.toContain("user_id");
    // Another person pulls none of it.
    const deck = await afterDeck(db);
    const theirs = await asUser(db, other, (q) => pull(q, deck, 100));
    expect(theirs.thoughts!.map((t) => t.body)).toEqual(["Somebody else's."]);
    expect(theirs.places).toEqual([]);
  });

  it("a first sync: thoughts from the newest back, then by seq from where it stood", async () => {
    const fresh = await createUser(db);
    const written: string[] = [];
    await asUser(db, fresh, async (q) => {
      for (let day = 1; day <= 9; day++) {
        written.push(
          await insertThought(q, {
            body: `Day ${day}.`,
            written_at: `2026-03-0${day}T09:00:00Z`,
            tz: "UTC",
          }),
        );
      }
      // Two at the same moment: the page break may fall between them.
      written.push(
        await insertThought(q, {
          body: "Day 9, again.",
          written_at: "2026-03-09T09:00:00Z",
          tz: "UTC",
        }),
      );
      await q("insert into fd_places (id, name) values ($1, 'A place')", [randomUUID()]);
    });
    type Initial = {
      thoughts: { id: string; written_at: string; body: string }[];
      more: boolean;
      seq?: number;
      places?: unknown[];
    };
    const initial = async (before?: { written_at: string; id: string }) =>
      asUser(
        db,
        fresh,
        async (q) =>
          (
            await q<{ page: Initial }>("select public.fd_pull_initial($1, $2, 3) as page", [
              before?.written_at ?? null,
              before?.id ?? null,
            ])
          )[0]!.page,
      );

    const first = await initial();
    expect(first.places).toHaveLength(1);
    expect(first.seq).toBeGreaterThan(0);
    // While the device unpacks older pages, something is written elsewhere.
    const meanwhile = await asUser(db, fresh, (q) =>
      insertThought(q, { body: "Meanwhile.", written_at: "2026-03-10T09:00:00Z", tz: "UTC" }),
    );

    const got = [...first.thoughts];
    let page = first;
    while (page.more) {
      page = await initial(got.at(-1));
      expect(page.seq).toBeUndefined();
      got.push(...page.thoughts);
    }
    expect(got.map((t) => t.id).sort()).toEqual([...written].sort());
    expect(got.map((t) => t.written_at)).toEqual(
      got
        .map((t) => t.written_at)
        .toSorted()
        .toReversed(),
    );
    expect(got[0]!.body).toMatch(/^Day 9/);
    // From the seq of the first page on, the ordinary pull brings what was missed, and only that.
    const after = await asUser(db, fresh, (q) => pull(q, first.seq!, 100));
    expect(after.thoughts!.map((t) => t.id)).toEqual([meanwhile]);
    await dropUser(db, fresh);
  });
});

describe.skipIf(!available)("the trash", () => {
  let db: pg.Client;
  let owner: string;
  let other: string;
  beforeAll(async () => {
    db = await open();
    owner = await createUser(db);
    other = await createUser(db);
  });
  afterAll(async () => {
    await dropUser(db, owner);
    await dropUser(db, other);
    await db.end();
  });

  it("thought.purge deletes for good, with its revisions, leaves a tombstone, and applies once", async () => {
    const made = create();
    const id = made.thought.id;
    const edit = {
      op_id: randomUUID(),
      kind: "thought.edit",
      id,
      base_revision: 1,
      changes: { body: "Edited." },
    };
    const purge = { op_id: randomUUID(), kind: "thought.purge", id };
    expect(
      (await asUser(db, owner, (q) => apply(q, [made, edit, purge]))).map((r) => r.status),
    ).toEqual(["applied", "applied", "applied"]);
    const left = await asUser(db, owner, async (q) => ({
      thoughts: await q("select 1 from fd_thoughts where id = $1", [id]),
      revisions: await q("select 1 from fd_thought_revisions where thought_id = $1", [id]),
      tombstones: await q("select table_name from fd_tombstones where row_id = $1", [id]),
    }));
    expect(left).toEqual({
      thoughts: [],
      revisions: [],
      tombstones: [{ table_name: "fd_thoughts" }],
    });
    // Sent again, and by a device that had not heard: gone is gone, and one tombstone is enough.
    const again = await asUser(db, owner, (q) =>
      apply(q, [purge, { op_id: randomUUID(), kind: "thought.purge", id }]),
    );
    expect(again.map((r) => r.status)).toEqual(["replayed", "applied"]);
    expect(
      await asUser(db, owner, (q) => q("select 1 from fd_tombstones where row_id = $1", [id])),
    ).toHaveLength(1);
    // Nobody purges another's thought.
    const theirs = await asUser(db, other, (q) => insertThought(q, { body: "Theirs." }));
    await asUser(db, owner, (q) =>
      apply(q, [{ op_id: randomUUID(), kind: "thought.purge", id: theirs }]),
    );
    expect(
      await asUser(db, other, (q) => q("select body from fd_thoughts where id = $1", [theirs])),
    ).toEqual([{ body: "Theirs." }]);
  });

  it("the purge job empties the trash of what has been there thirty days, and run again finds nothing", async () => {
    const [old, recent, kept] = await asUser(db, owner, async (q) => [
      await insertThought(q, { body: "Thrown away long ago." }),
      await insertThought(q, { body: "Thrown away last week." }),
      await insertThought(q, { body: "Never thrown away, however old." }),
    ]);
    await db.query("update fd_thoughts set deleted_at = now() - interval '31 days' where id = $1", [
      old,
    ]);
    await db.query("update fd_thoughts set deleted_at = now() - interval '7 days' where id = $1", [
      recent,
    ]);
    await db.query(
      "update fd_thoughts set created_at = now() - interval '10 years' where id = $1",
      [kept],
    );
    const stale = randomUUID();
    await db.query(
      "insert into fd_applied_ops (op_id, user_id, applied_at) values ($1, $2, now() - interval '40 days')",
      [stale, owner],
    );

    // Only the server may run it.
    await expect(asUser(db, owner, (q) => q("select public.fd_purge()"))).rejects.toThrow(
      /permission denied/,
    );
    const first = (await db.query("select public.fd_purge() as done")).rows[0].done;
    expect(first.thoughts).toBeGreaterThanOrEqual(1);
    expect(first.ops).toBeGreaterThanOrEqual(1);
    const left = await asUser(db, owner, (q) =>
      q("select id from fd_thoughts where id = any($1)", [[old, recent, kept]]),
    );
    expect(left.map((row) => row.id).sort()).toEqual([recent, kept].sort());
    // What it took is told to the devices, like any other deletion.
    expect(
      await asUser(db, owner, (q) =>
        q("select table_name from fd_tombstones where row_id = $1", [old]),
      ),
    ).toEqual([{ table_name: "fd_thoughts" }]);
    expect((await db.query("select 1 from fd_applied_ops where op_id = $1", [stale])).rows).toEqual(
      [],
    );
    // Idempotent: nothing is left for a second run.
    expect((await db.query("select public.fd_purge() as done")).rows[0].done).toEqual({
      thoughts: 0,
      ops: 0,
    });
  });
});

describe.skipIf(!available)("sketches", () => {
  let db: pg.Client;
  let owner: string;
  beforeAll(async () => {
    db = await open();
    owner = await createUser(db);
  });
  afterAll(async () => {
    await dropUser(db, owner);
    await db.end();
  });

  it("a drawing is kept once, before its thought, pulled without its strokes, and goes when its thought is deleted for good", async () => {
    const sketch = { id: randomUUID(), data: "1AAEAAAUyAQ", aspect: "portrait" };
    const drawn = { op_id: randomUUID(), kind: "sketch.create", sketch };
    const made = create({ sketch_id: sketch.id, body: "" });
    expect(
      (await asUser(db, owner, (q) => apply(q, [drawn, made, drawn]))).map((r) => r.status),
    ).toEqual(["applied", "applied", "replayed"]);
    // The same id under another operation's name, with other strokes: nothing is overwritten.
    await asUser(db, owner, (q) =>
      apply(q, [
        { op_id: randomUUID(), kind: "sketch.create", sketch: { ...sketch, data: "1other" } },
      ]),
    );
    expect(
      await asUser(db, owner, (q) =>
        q("select data, aspect from fd_sketches where id = $1", [sketch.id]),
      ),
    ).toEqual([{ data: "1AAEAAAUyAQ", aspect: "portrait" }]);
    // A sketch alone is a thought: no words are needed.
    expect(
      await asUser(db, owner, (q) =>
        q("select body, sketch_id from fd_thoughts where id = $1", [made.thought.id]),
      ),
    ).toEqual([{ body: "", sketch_id: sketch.id }]);
    // A thought whose drawing never arrived is refused, not saved pointing at nothing.
    const orphan = create({ sketch_id: randomUUID(), body: "" });
    expect((await asUser(db, owner, (q) => apply(q, [orphan])))[0]).toMatchObject({
      status: "refused",
      code: "23503",
    });

    const since = await afterDeck(db);
    const page = (
      await asUser(db, owner, (q) =>
        q<{ page: { sketches: Record<string, unknown>[] } }>(
          "select public.fd_pull($1, 100) as page",
          [since],
        ),
      )
    )[0]!.page;
    expect(page.sketches.map((s) => [s.id, s.aspect, "data" in s])).toEqual([
      [sketch.id, "portrait", false],
    ]);

    await asUser(db, owner, (q) =>
      apply(q, [{ op_id: randomUUID(), kind: "thought.purge", id: made.thought.id }]),
    );
    expect(
      await asUser(db, owner, (q) => q("select 1 from fd_sketches where id = $1", [sketch.id])),
    ).toEqual([]);
  });

  it("the purge job takes the drawings of the thoughts it deletes", async () => {
    const sketch = { id: randomUUID(), data: "1AAEAAAUyAQ", aspect: "square" };
    const made = create({ sketch_id: sketch.id });
    await asUser(db, owner, (q) =>
      apply(q, [{ op_id: randomUUID(), kind: "sketch.create", sketch }, made]),
    );
    await db.query("update fd_thoughts set deleted_at = now() - interval '40 days' where id = $1", [
      made.thought.id,
    ]);
    expect(
      (await db.query("select public.fd_purge() as done")).rows[0].done.thoughts,
    ).toBeGreaterThanOrEqual(1);
    expect((await db.query("select 1 from fd_sketches where id = $1", [sketch.id])).rows).toEqual(
      [],
    );
    expect((await db.query("select public.fd_purge() as done")).rows[0].done).toEqual({
      thoughts: 0,
      ops: 0,
    });
  });
});

describe.skipIf(!available)("places and settings", () => {
  let db: pg.Client;
  let owner: string;
  let other: string;
  beforeAll(async () => {
    db = await open();
    owner = await createUser(db);
    other = await createUser(db);
  });
  afterAll(async () => {
    await dropUser(db, owner);
    await dropUser(db, other);
    await db.end();
  });
  const op = (kind: string, rest: Record<string, unknown>) => ({
    op_id: randomUUID(),
    kind,
    ...rest,
  });
  const place = (over: Record<string, unknown> = {}) => ({
    id: randomUUID(),
    name: "Bushwick, New York",
    lat: 40.6782,
    lng: -73.9442,
    ...over,
  });

  it("a place is made once, and a rename is the owner's word on every thought written there", async () => {
    const home = place();
    const [one, two] = [
      create({ place_id: home.id, lat: 40.6782, lng: -73.9442 }),
      create({ place_id: home.id }),
    ];
    await asUser(db, owner, async (q) => {
      const made = op("place.create", { place: home });
      expect((await apply(q, [made, one, two])).map((r) => r.status)).toEqual([
        "applied",
        "applied",
        "applied",
      ]);
      // The same place again, even under another name, is the place it was.
      expect(
        (await apply(q, [made, op("place.create", { place: { ...home, name: "Elsewhere" } })])).map(
          (r) => r.status,
        ),
      ).toEqual(["replayed", "applied"]);
      expect(await q("select name, source from fd_places where id = $1", [home.id])).toEqual([
        { name: "Bushwick, New York", source: "device" },
      ]);

      expect((await apply(q, [op("place.rename", { id: home.id, name: "Home" })]))[0]!.status).toBe(
        "applied",
      );
      expect(
        await q(
          "select p.name, p.source, t.revision from fd_thoughts t join fd_places p on p.id = t.place_id where t.id = any($1::uuid[])",
          [[one.thought.id, two.thought.id]],
        ),
      ).toEqual([
        { name: "Home", source: "owner", revision: 1 },
        { name: "Home", source: "owner", revision: 1 },
      ]);
      // A device that pulls is given the place as it now is.
      const page = (
        await q<{ page: { places: { id: string; name: string }[] } }>(
          "select public.fd_pull(0, 500) as page",
        )
      )[0]!.page;
      expect(page.places.filter((p) => p.id === home.id).map((p) => p.name)).toEqual(["Home"]);
      // A name must be a name, and a place must exist.
      const refused = await apply(q, [
        op("place.rename", { id: home.id, name: "  " }),
        op("place.rename", { id: randomUUID(), name: "Nowhere" }),
        op("place.create", { place: { name: "No id" } }),
      ]);
      expect(refused.map((r) => r.status)).toEqual(["refused", "refused", "refused"]);
    });
    // Somebody else's place cannot be renamed.
    await asUser(db, other, async (q) => {
      expect(
        (await apply(q, [op("place.rename", { id: home.id, name: "Mine now" })]))[0]!.status,
      ).toBe("refused");
    });
  });

  it("clearing a place forgets where it is, and where its thoughts were written, and keeps the name", async () => {
    const cafe = place({ name: "The café on 5th" });
    const there = create({ place_id: cafe.id, lat: 40.6782, lng: -73.9442, accuracy_m: 12 });
    const elsewhere = create({ lat: 51.5074, lng: -0.1278 });
    await asUser(db, owner, async (q) => {
      await apply(q, [op("place.create", { place: cafe }), there, elsewhere]);
      expect((await apply(q, [op("place.clear", { id: cafe.id })]))[0]!.status).toBe("applied");
      expect(await q("select name, lat, lng from fd_places where id = $1", [cafe.id])).toEqual([
        { name: "The café on 5th", lat: null, lng: null },
      ]);
      expect(
        await q("select lat, lng, accuracy_m, place_id, revision from fd_thoughts where id = $1", [
          there.thought.id,
        ]),
      ).toEqual([{ lat: null, lng: null, accuracy_m: null, place_id: cafe.id, revision: 1 }]);
      expect(
        await q("select lat, lng from fd_thoughts where id = $1", [elsewhere.thought.id]),
      ).toEqual([{ lat: 51.5074, lng: -0.1278 }]);
      // One thought's coordinates alone.
      await apply(q, [op("thought.unlocate", { id: elsewhere.thought.id })]);
      expect(
        await q("select lat, lng, revision from fd_thoughts where id = $1", [elsewhere.thought.id]),
      ).toEqual([{ lat: null, lng: null, revision: 1 }]);
    });
  });

  it("a fix that comes after the stamp completes the thought, and is not an edit; a later change of place is", async () => {
    const [first, second] = [
      place(),
      place({ name: "London, England", lat: 51.5074, lng: -0.1278 }),
    ];
    const thought = create();
    await asUser(db, owner, async (q) => {
      await apply(q, [
        op("place.create", { place: first }),
        op("place.create", { place: second }),
        thought,
      ]);
      const fix = op("thought.locate", {
        id: thought.thought.id,
        lat: 40.6782,
        lng: -73.9442,
        accuracy_m: 30,
        place_id: first.id,
      });
      expect((await apply(q, [fix]))[0]!.status).toBe("applied");
      const located = await q(
        "select lat, lng, accuracy_m, place_id, revision from fd_thoughts where id = $1",
        [thought.thought.id],
      );
      expect(located).toEqual([
        { lat: 40.6782, lng: -73.9442, accuracy_m: 30, place_id: first.id, revision: 1 },
      ]);
      expect(
        await q("select count(*)::int as n from fd_thought_revisions where thought_id = $1", [
          thought.thought.id,
        ]),
      ).toEqual([{ n: 0 }]);
      // A second fix does not move a thought that already says where it was written.
      await apply(q, [
        op("thought.locate", {
          id: thought.thought.id,
          lat: 51.5074,
          lng: -0.1278,
          accuracy_m: 5,
          place_id: second.id,
        }),
      ]);
      expect(
        await q("select lat, lng, accuracy_m, place_id, revision from fd_thoughts where id = $1", [
          thought.thought.id,
        ]),
      ).toEqual(located);
      // The owner changing the place is an edit: the version before is kept.
      await apply(q, [
        op("thought.edit", {
          id: thought.thought.id,
          base_revision: 1,
          changes: { place_id: second.id },
        }),
      ]);
      expect(
        await q("select place_id, revision from fd_thoughts where id = $1", [thought.thought.id]),
      ).toEqual([{ place_id: second.id, revision: 2 }]);
      expect(
        await q("select place_id from fd_thought_revisions where thought_id = $1", [
          thought.thought.id,
        ]),
      ).toEqual([{ place_id: first.id }]);
    });
  });

  it("settings are one row, made when first changed; only what is named changes", async () => {
    await asUser(db, owner, async (q) => {
      expect(await q("select count(*)::int as n from fd_settings")).toEqual([{ n: 0 }]);
      expect((await apply(q, [op("settings.set", { changes: { place: true } })]))[0]!.status).toBe(
        "applied",
      );
      expect(await q("select place, weather, theme, lock_after_s from fd_settings")).toEqual([
        { place: true, weather: false, theme: "system", lock_after_s: 300 },
      ]);
      await apply(q, [op("settings.set", { changes: { theme: "night", lock_after_s: null } })]);
      expect(await q("select place, theme, lock_after_s from fd_settings")).toEqual([
        { place: true, theme: "night", lock_after_s: null },
      ]);
      expect(
        (await apply(q, [op("settings.set", { changes: { theme: "purple" } })]))[0]!.status,
      ).toBe("refused");
      const page = (
        await q<{ page: { settings: { place: boolean }[] } }>(
          "select public.fd_pull(0, 500) as page",
        )
      )[0]!.page;
      expect(page.settings.map((s) => s.place)).toEqual([true]);
    });
    // Each owner has their own.
    await asUser(db, other, async (q) => {
      expect(await q("select count(*)::int as n from fd_settings")).toEqual([{ n: 0 }]);
    });
  });
});

describe.skipIf(!available)("the prompt deck", () => {
  let db: pg.Client;
  let owner: string;
  let other: string;
  beforeAll(async () => {
    db = await open();
    owner = await createUser(db);
    other = await createUser(db);
  });
  afterAll(async () => {
    await dropUser(db, owner);
    await dropUser(db, other);
    await db.end();
  });
  const op = (kind: string, rest: Record<string, unknown>) => ({
    op_id: randomUUID(),
    kind,
    ...rest,
  });

  it("the built-in deck is in the database, word for word, and everyone may read it", async () => {
    const { BUILTIN_PROMPTS } = await import("@feed/shared/prompts");
    await asUser(db, owner, async (q) => {
      const rows = await q<{ text: string; id: string; made: string }>(
        "select text, id, md5('feed prompt: ' || text)::uuid::text as made from fd_prompts where is_builtin",
      );
      expect(rows.map((row) => row.text).sort()).toEqual(
        BUILTIN_PROMPTS.map((prompt) => prompt.text).sort(),
      );
      // A card's id is made from its words.
      expect(rows.every((row) => row.id === row.made)).toBe(true);
      const page = (
        await q<{ page: { prompts: { id: string }[] } }>(
          "select public.fd_pull_initial(null, null, 10) as page",
        )
      )[0]!.page;
      expect(page.prompts.length).toBeGreaterThanOrEqual(BUILTIN_PROMPTS.length);
    });
  });

  it("the nudge's window, days and clock are settings, and only a window that is one is kept", async () => {
    await asUser(db, owner, async (q) => {
      await apply(q, [op("settings.set", { changes: { theme: "day" } })]);
      const read = () =>
        q("select nudges, nudge_from, nudge_to, nudge_days, nudge_tz from fd_settings");
      // Off until asked for, nine to nine, every day.
      expect(await read()).toEqual([
        {
          nudges: false,
          nudge_from: 9,
          nudge_to: 21,
          nudge_days: [0, 1, 2, 3, 4, 5, 6],
          nudge_tz: "UTC",
        },
      ]);
      const set = async (changes: Record<string, unknown>) =>
        (await apply(q, [op("settings.set", { changes })]))[0]!.status;
      expect(
        await set({
          nudges: true,
          nudge_from: 7,
          nudge_to: 10,
          nudge_days: [5, 0],
          nudge_tz: "Asia/Tokyo",
        }),
      ).toBe("applied");
      expect(await read()).toEqual([
        { nudges: true, nudge_from: 7, nudge_to: 10, nudge_days: [0, 5], nudge_tz: "Asia/Tokyo" },
      ]);
      expect(await set({ nudge_days: [] })).toBe("applied");
      for (const bad of [
        { nudge_from: 10 },
        { nudge_to: 25 },
        { nudge_from: -1 },
        { nudge_days: [7] },
        { nudge_tz: "Mars/Olympus" },
      ])
        expect(await set(bad), JSON.stringify(bad)).toBe("refused");
      expect(await read()).toEqual([
        { nudges: true, nudge_from: 7, nudge_to: 10, nudge_days: [], nudge_tz: "Asia/Tokyo" },
      ]);
    });
  });

  it("the owner adds a card of their own, keeps a thought's card, retires cards, and chooses how often", async () => {
    const mine = { id: randomUUID(), text: "What did the harbour look like this morning?" };
    const thought = create({ prompt_id: mine.id });
    await asUser(db, owner, async (q) => {
      const made = op("prompt.create", { prompt: mine });
      expect((await apply(q, [made, thought, made])).map((r) => r.status)).toEqual([
        "applied",
        "applied",
        "replayed",
      ]);
      expect(await q("select text, is_builtin from fd_prompts where id = $1", [mine.id])).toEqual([
        { text: mine.text, is_builtin: false },
      ]);
      expect(
        await q("select prompt_id from fd_thoughts where id = $1", [thought.thought.id]),
      ).toEqual([{ prompt_id: mine.id }]);
      const [builtin] = await q<{ id: string }>(
        "select id from fd_prompts where is_builtin order by text limit 1",
      );
      await apply(q, [
        op("settings.set", {
          changes: { prompts: "sometimes", retired_prompts: [mine.id, builtin!.id] },
        }),
      ]);
      expect(await q("select prompts, retired_prompts from fd_settings")).toEqual([
        { prompts: "sometimes", retired_prompts: [mine.id, builtin!.id] },
      ]);
      // Brought back: the list is what the device last said, whole.
      await apply(q, [op("settings.set", { changes: { retired_prompts: [] } })]);
      expect(await q("select prompts, retired_prompts from fd_settings")).toEqual([
        { prompts: "sometimes", retired_prompts: [] },
      ]);
      const refused = await apply(q, [
        op("settings.set", { changes: { prompts: "constantly" } }),
        op("prompt.create", { prompt: { id: randomUUID(), text: "  " } }),
        op("prompt.create", { prompt: { text: "No id." } }),
      ]);
      expect(refused.map((r) => r.status)).toEqual(["refused", "refused", "refused"]);
    });
    // Somebody else has the deck, and not this owner's card.
    await asUser(db, other, async (q) => {
      expect(await q("select count(*)::int as n from fd_prompts where id = $1", [mine.id])).toEqual(
        [{ n: 0 }],
      );
      expect(
        (await q<{ n: number }>("select count(*)::int as n from fd_prompts where is_builtin"))[0]!
          .n,
      ).toBe(200);
    });
  });
});
