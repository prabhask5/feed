// Thoughts in the database (spec 04): the page a thought belongs to, revisions, the trash,
// and who may see what.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, available, createUser, dropUser, insertThought, open } from "./support/helpers.ts";

describe.skipIf(!available)("thoughts", () => {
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

  it("belongs to the page of the place it was written, with its tags found", async () => {
    const row = await asUser(db, owner, async (q) => {
      const id = await insertThought(q, { body: "Ten to midnight in Tokyo. #night #Night" });
      return (
        await q(
          "select local_date::text, tags, revision, user_id, seq from fd_thoughts where id = $1",
          [id],
        )
      )[0]!;
    });
    expect(row.local_date).toBe("2026-05-03");
    expect(row.tags).toEqual(["night"]);
    expect(row.revision).toBe(1);
    expect(row.user_id).toBe(owner);
    expect(Number(row.seq)).toBeGreaterThan(0);
  });

  it("refuses a time zone that does not exist, and a thought with nothing in it", async () => {
    await expect(
      asUser(db, owner, (q) => insertThought(q, { tz: "Mars/Olympus" })),
    ).rejects.toThrow(/Unknown time zone/);
    await expect(asUser(db, owner, (q) => insertThought(q, { body: "   " }))).rejects.toThrow(
      /fd_thoughts_content_chk/,
    );
    await expect(
      asUser(db, owner, (q) => insertThought(q, { lat: 35.123456, lng: 135.1 })),
    ).rejects.toThrow(/fd_thoughts_lat_chk/);
  });

  it("an edit writes exactly one revision; what is not an edit writes none", async () => {
    const id = await asUser(db, owner, (q) => insertThought(q, { body: "First words." }));
    const revisions = () =>
      asUser(db, owner, (q) =>
        q(
          "select revision, body from fd_thought_revisions where thought_id = $1 order by revision",
          [id],
        ),
      );

    await asUser(db, owner, (q) => q("update fd_thoughts set pinned = true where id = $1", [id]));
    expect(await revisions()).toEqual([]);

    await asUser(db, owner, (q) =>
      q("update fd_thoughts set body = 'Second words.' where id = $1", [id]),
    );
    expect(await revisions()).toEqual([{ revision: 1, body: "First words." }]);

    await asUser(db, owner, (q) =>
      q("update fd_thoughts set written_at = written_at - interval '1 day' where id = $1", [id]),
    );
    expect((await revisions()).map((r) => r.revision)).toEqual([1, 2]);
    const now = await asUser(db, owner, (q) =>
      q("select revision, body from fd_thoughts where id = $1", [id]),
    );
    expect(now).toEqual([{ revision: 3, body: "Second words." }]);
  });

  it("a revision is never changed, by anyone", async () => {
    const id = await asUser(db, owner, (q) => insertThought(q));
    await asUser(db, owner, (q) =>
      q("update fd_thoughts set body = 'Edited.' where id = $1", [id]),
    );
    await expect(
      asUser(db, owner, (q) =>
        q("update fd_thought_revisions set body = 'Rewritten.' where thought_id = $1", [id]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.query("update fd_thought_revisions set body = 'Rewritten.' where thought_id = $1", [id]),
    ).rejects.toThrow(/never changed/);
  });

  it("deleting a thought for good takes its revisions and leaves a tombstone", async () => {
    const id = await asUser(db, owner, (q) => insertThought(q));
    await asUser(db, owner, (q) =>
      q("update fd_thoughts set body = 'Edited.' where id = $1", [id]),
    );
    await asUser(db, owner, (q) => q("delete from fd_thoughts where id = $1", [id]));
    const left = await asUser(db, owner, async (q) => ({
      revisions: await q("select 1 from fd_thought_revisions where thought_id = $1", [id]),
      tombstones: await q("select table_name from fd_tombstones where row_id = $1", [id]),
    }));
    expect(left.revisions).toEqual([]);
    expect(left.tombstones).toEqual([{ table_name: "fd_thoughts" }]);
  });

  it("takes a zone by its name, and nothing else; and the check costs next to nothing", async () => {
    for (const tz of [
      "Asia/Tokyo",
      "UTC",
      "America/Argentina/Buenos_Aires",
      "Etc/GMT+5",
      "Europe/London",
    ]) {
      await asUser(db, owner, (q) => insertThought(q, { tz }));
    }
    for (const tz of [
      "Mars/Olympus",
      "+05:00",
      "5",
      "",
      "UTC; drop table x",
      "EST5EDT4,M3.2.0,M11.1.0",
    ]) {
      await expect(
        asUser(db, owner, (q) => insertThought(q, { tz })),
        tz,
      ).rejects.toThrow(/Unknown time zone/);
    }
    // 0001 read the zone files for every thought: 40 ms each. Five hundred now take a moment.
    const started = Date.now();
    await asUser(db, owner, (q) =>
      q(
        `insert into fd_thoughts (id, body, written_at, tz)
         select gen_random_uuid(), 'Thought ' || g, now() - (g || ' minutes')::interval, 'Asia/Tokyo' from generate_series(1, 500) g`,
      ),
    );
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("is found without its accents", async () => {
    const id = await asUser(db, owner, (q) =>
      insertThought(q, { body: "Un café à l'École, déjà." }),
    );
    const found = await asUser(db, owner, (q) =>
      q(
        "select id from fd_thoughts where search @@ to_tsquery('simple', 'cafe & ecole & deja') and id = $1",
        [id],
      ),
    );
    expect(found).toEqual([{ id }]);
  });

  it("another person reads and writes nothing of it", async () => {
    const id = await asUser(db, owner, (q) => insertThought(q, { body: "Mine alone." }));
    await asUser(db, owner, (q) =>
      q("update fd_thoughts set body = 'Mine alone, edited.' where id = $1", [id]),
    );
    const seen = await asUser(db, other, async (q) => ({
      thoughts: await q("select id from fd_thoughts where id = $1", [id]),
      revisions: await q("select 1 from fd_thought_revisions where thought_id = $1", [id]),
      updated: await q("update fd_thoughts set body = 'Theirs.' where id = $1 returning id", [id]),
      deleted: await q("delete from fd_thoughts where id = $1 returning id", [id]),
    }));
    expect(seen).toEqual({ thoughts: [], revisions: [], updated: [], deleted: [] });
    await expect(asUser(db, other, (q) => insertThought(q, { user_id: owner }))).rejects.toThrow(
      /row-level security/,
    );
    await expect(asUser(db, null, (q) => q("select id from fd_thoughts"))).rejects.toThrow(
      /permission denied/,
    );
    expect(
      await asUser(db, owner, (q) => q("select body from fd_thoughts where id = $1", [id])),
    ).toEqual([{ body: "Mine alone, edited." }]);
  });

  it("every other table is the owner's alone too", async () => {
    const place = randomUUID();
    const sketch = randomUUID();
    await asUser(db, owner, async (q) => {
      await q("insert into fd_places (id, name) values ($1, 'Ichijoji, Kyoto')", [place]);
      await q("insert into fd_sketches (id, data) values ($1, '1abc')", [sketch]);
      await q("insert into fd_settings (theme) values ('night')");
      await q("insert into fd_prompts (text) values ('What did the light do today?')");
      await q("insert into fd_applied_ops (op_id) values ($1)", [randomUUID()]);
    });
    await db.query("insert into fd_devices (user_id, name, kind) values ($1, 'A phone', 'pwa')", [
      owner,
    ]);
    await db.query("insert into fd_auth_events (user_id, kind) values ($1, 'passcode_success')", [
      owner,
    ]);
    await db.query(
      "insert into fd_api_tokens (user_id, name, token_hash, hint) values ($1, 'Shortcut', $2, 'fd_ab')",
      [owner, randomUUID()],
    );
    const tables = [
      "fd_places",
      "fd_sketches",
      "fd_settings",
      "fd_prompts",
      "fd_applied_ops",
      "fd_devices",
      "fd_auth_events",
      "fd_tombstones",
    ];
    for (const table of tables) {
      // (The built-in deck of prompts belongs to no one and is read by everyone.)
      const mine = table === "fd_prompts" ? `${table} where not is_builtin` : table;
      expect(await asUser(db, other, (q) => q(`select 1 from ${mine}`)), table).toEqual([]);
    }
    // The owner sees their tokens, but never a token's hash; nor may they write the server's tables.
    expect(await asUser(db, owner, (q) => q("select name, hint from fd_api_tokens"))).toEqual([
      { name: "Shortcut", hint: "fd_ab" },
    ]);
    await expect(
      asUser(db, owner, (q) => q("select token_hash from fd_api_tokens")),
    ).rejects.toThrow(/permission denied/);
    expect(await asUser(db, other, (q) => q("select name from fd_api_tokens"))).toEqual([]);
    await expect(
      asUser(db, owner, (q) => q("insert into fd_devices (name, kind) values ('x', 'web')")),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(db, owner, (q) => q("delete from fd_auth_events"))).rejects.toThrow(
      /permission denied/,
    );
  });

  it("built-in prompts are read by everyone and changed by no one", async () => {
    const text = `A built-in prompt ${randomUUID()}`;
    await db.query("insert into fd_prompts (user_id, text, is_builtin) values (null, $1, true)", [
      text,
    ]);
    expect(
      await asUser(db, other, (q) =>
        q("select is_builtin from fd_prompts where text = $1", [text]),
      ),
    ).toEqual([{ is_builtin: true }]);
    expect(
      await asUser(db, other, (q) =>
        q("update fd_prompts set text = 'changed' where text = $1 returning id", [text]),
      ),
    ).toEqual([]);
    expect(
      await asUser(db, other, (q) =>
        q("delete from fd_prompts where text = $1 returning id", [text]),
      ),
    ).toEqual([]);
    await db.query("delete from fd_prompts where text = $1", [text]);
  });
});
