// The pull cursor (spec 04): `seq` strictly increases across inserts and updates, and a pull
// by `seq` never misses a committed row, however the writers interleave.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asUser,
  available,
  become,
  createUser,
  dropUser,
  insertThought,
  open,
  type Q,
} from "./support/helpers.ts";

describe.skipIf(!available)("the pull cursor", () => {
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

  it("gives every insert and every update a higher seq", async () => {
    const seqs: number[] = [];
    const id = await asUser(db, owner, (q) => insertThought(q));
    const read = async () =>
      seqs.push(
        Number(
          (await asUser(db, owner, (q) => q("select seq from fd_thoughts where id = $1", [id])))[0]!
            .seq,
        ),
      );
    await read();
    await asUser(db, owner, (q) => q("update fd_thoughts set pinned = true where id = $1", [id]));
    await read();
    await asUser(db, owner, (q) =>
      q("update fd_thoughts set body = 'Edited.' where id = $1", [id]),
    );
    await read();
    await asUser(db, owner, (q) => insertThought(q));
    const top = Number(
      (await asUser(db, owner, (q) => q("select max(seq) as top from fd_thoughts")))[0]!.top,
    );
    expect(seqs[1]).toBeGreaterThan(seqs[0]!);
    expect(seqs[2]).toBeGreaterThan(seqs[1]!);
    expect(top).toBeGreaterThan(seqs[2]!);
  });

  it("a writer that took its seq first commits first: a later writer waits for it", async () => {
    const [first, second] = [await open(), await open()];
    const q =
      (client: pg.Client): Q =>
      async (sql, params) =>
        (await client.query(sql, params as never[])).rows as never;
    await first.query("begin");
    await become(first, owner);
    const a = await insertThought(q(first));

    await second.query("begin");
    await become(second, owner);
    let secondDone = false;
    const b = insertThought(q(second)).then((id) => {
      secondDone = true;
      return id;
    });
    // The second writer is held; and a reader meanwhile sees neither row.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(secondDone).toBe(false);
    expect(
      await asUser(db, owner, (r) => r("select id from fd_thoughts where id = $1", [a])),
    ).toEqual([]);

    await first.query("commit");
    const bId = await b;
    await second.query("commit");
    const rows = await asUser(db, owner, (r) =>
      r("select id, seq from fd_thoughts where id = any($1) order by seq", [[a, bId]]),
    );
    expect(rows.map((row) => row.id)).toEqual([a, bId]);
    await Promise.all([first.end(), second.end()]);
  });

  it("with many writers at once, a reader pulling by seq misses nothing", async () => {
    const WRITERS = 8;
    const EACH = 20;
    const written = new Set<string>();
    let writing = true;

    // A device pulling: everything after the highest seq it has seen, again and again.
    const pulled = new Map<string, number>();
    const reader = await open();
    const pull = (async () => {
      let cursor = Number(
        (
          await asUser(reader, owner, (q) =>
            q("select coalesce(max(seq), 0) as top from fd_thoughts"),
          )
        )[0]!.top,
      );
      const once = async () => {
        const rows = await asUser(reader, owner, (q) =>
          q("select id, seq from fd_thoughts where seq > $1 order by seq", [cursor]),
        );
        for (const row of rows) {
          pulled.set(row.id as string, Number(row.seq));
          cursor = Math.max(cursor, Number(row.seq));
        }
      };
      while (writing) await once();
      await once();
    })();

    await Promise.all(
      Array.from({ length: WRITERS }, async (_, w) => {
        const client = await open();
        const mine: string[] = [];
        for (let i = 0; i < EACH; i++) {
          // Now and then two rows in one transaction, and an update of an earlier row.
          await asUser(client, owner, async (q) => {
            const id = await insertThought(q, { body: `Writer ${w}, thought ${i}.` });
            mine.push(id);
            written.add(id);
            if (i % 5 === 4) {
              const second = await insertThought(q, {
                id: randomUUID(),
                body: `Writer ${w}, another.`,
              });
              written.add(second);
              await q("update fd_thoughts set pinned = true where id = $1", [mine[i - 1]]);
            }
          });
        }
        await client.end();
      }),
    );
    writing = false;
    await pull;
    await reader.end();

    expect(written.size).toBe(WRITERS * EACH + WRITERS * (EACH / 5));
    // Every row that was written was pulled, at its final seq.
    const final = await asUser(db, owner, (q) =>
      q("select id, seq from fd_thoughts where id = any($1)", [[...written]]),
    );
    expect(final.length).toBe(written.size);
    for (const row of final)
      expect(pulled.get(row.id as string), row.id as string).toBe(Number(row.seq));
    const seqs = final.map((row) => Number(row.seq));
    expect(new Set(seqs).size).toBe(seqs.length);
  }, 60_000);
});
