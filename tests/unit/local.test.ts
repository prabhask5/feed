// The on-device store and the sync engine (spec 06), against a server in memory that keeps
// the real one's rules and fails the way a network does.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it } from "vitest";
import {
  backoffMs,
  DB_VERSION,
  type Op,
  openDatabase,
  request,
  Store,
  STORES,
  Sync,
  type ThoughtRow,
  transact,
  upgrade,
  uuidv7,
} from "@feed/local";
import { FakeServer } from "../support/fake-server.ts";

const open: Store[] = [];
afterEach(() => {
  for (const store of open.splice(0)) store.close();
});

/** A device: a store of its own, and an engine that talks to `server`. */
async function device(
  server: FakeServer,
  options: { page?: number; name?: string; factory?: IDBFactory } = {},
) {
  const factory = options.factory ?? new IDBFactory();
  const store = await Store.open({ name: options.name ?? `device-${open.length}`, factory });
  open.push(store);
  const waits: number[] = [];
  const sync = new Sync(store, server.transport(), {
    page: options.page ?? 500,
    later: (_run, ms) => waits.push(ms),
  });
  return { store, sync, waits, factory };
}
const write = (store: Store, body: string, writtenAt?: number) =>
  store.createThought({ body, tz: "Asia/Tokyo", writtenAt });
const ids = (rows: ThoughtRow[]) => rows.map((row) => row.id);
const rowsOf = async (store: Store) =>
  (await store.all()).map(
    ({ id, body, revision, pinned, deleted_at, edit_conflict, tags, local_date }) => ({
      id,
      body,
      revision,
      pinned,
      deleted: deleted_at !== null,
      edit_conflict,
      tags,
      local_date,
    }),
  );
const onServer = (server: FakeServer) =>
  [...server.thoughts.values()]
    .sort((a, b) => (a.written_at + a.id < b.written_at + b.id ? -1 : 1))
    .map(({ id, body, revision, pinned, deleted_at, edit_conflict, tags, local_date }) => ({
      id,
      body,
      revision,
      pinned,
      deleted: deleted_at !== null,
      edit_conflict,
      tags,
      local_date,
    }));

describe("writing", () => {
  it("a thought and its operation are saved together, with no server in sight", async () => {
    const server = new FakeServer();
    server.offline = true;
    const { store } = await device(server);
    const row = await write(
      store,
      "Ten to midnight in Tokyo. #night",
      Date.parse("2026-05-03T14:50:00Z"),
    );
    expect(row).toMatchObject({
      local_date: "2026-05-03",
      tags: ["night"],
      revision: 1,
      seq: 0,
      source: "app",
    });
    expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await store.get(row.id)).toEqual(row);
    const [entry] = await store.outbox(10);
    expect(entry).toMatchObject({
      target: row.id,
      op: { kind: "thought.create", thought: { id: row.id, body: row.body, tz: "Asia/Tokyo" } },
    });
    expect(await store.status()).toEqual({
      unsent: 1,
      refused: 0,
      unpacking: true,
      signedOut: false,
    });
  });

  it("is still there when the app is opened again", async () => {
    const server = new FakeServer();
    server.offline = true;
    const first = await device(server, { name: "kept" });
    const row = await write(first.store, "Written offline, and then the app was closed.");
    first.store.close();
    const again = await device(server, { name: "kept", factory: first.factory });
    expect(await again.store.get(row.id)).toEqual(row);
    expect((await again.store.outbox(10)).map((entry) => entry.target)).toEqual([row.id]);
  });

  it("every kind of change is one row and one operation", async () => {
    const { store } = await device(new FakeServer());
    const row = await write(store, "First words.");
    const edited = await store.editThought(row.id, { body: "Second words. #edit" });
    expect(edited).toMatchObject({ body: "Second words. #edit", tags: ["edit"], revision: 2 });
    await store.pinThought(row.id, true);
    await store.deleteThought(row.id);
    expect(await store.latest(10)).toEqual([]);
    await store.restoreThought(row.id);
    expect(ids(await store.latest(10))).toEqual([row.id]);
    const ops = (await store.outbox(10)).map((entry) => entry.op);
    expect(ops.map((op) => op.kind)).toEqual([
      "thought.create",
      "thought.edit",
      "thought.pin",
      "thought.delete",
      "thought.restore",
    ]);
    // A second edit is made on the first: each says the version it replaces.
    await store.editThought(row.id, { body: "Third words." });
    expect(
      (await store.outbox(10))
        .map((entry) => entry.op)
        .filter((op) => op.kind === "thought.edit")
        .map((op) => op.base_revision),
    ).toEqual([1, 2]);
    await expect(store.editThought(uuidv7(), { body: "Nothing." })).rejects.toThrow(
      /no such thought/,
    );
    expect(await store.outbox(10)).toHaveLength(6);
  });

  it("the newest thoughts come newest first, a page at a time, without the trash", async () => {
    const { store } = await device(new FakeServer());
    const day = Date.parse("2026-05-01T09:00:00Z");
    const written = [];
    for (let i = 0; i < 7; i++)
      written.push(await write(store, `Thought ${i}.`, day + i * 3_600_000));
    await store.deleteThought(written[5]!.id);
    const first = await store.latest(3);
    expect(first.map((row) => row.body)).toEqual(["Thought 6.", "Thought 4.", "Thought 3."]);
    expect((await store.latest(3, first.at(-1)!.written_at)).map((row) => row.body)).toEqual([
      "Thought 2.",
      "Thought 1.",
      "Thought 0.",
    ]);
    expect(await store.count()).toBe(7);
  });

  it("tells whoever is listening which thoughts changed", async () => {
    const { store } = await device(new FakeServer());
    const heard: (string[] | null)[] = [];
    const stop = store.onChange((changed) => heard.push(changed));
    const row = await write(store, "Heard.");
    await store.pinThought(row.id, true);
    stop();
    await write(store, "Not heard.");
    expect(heard).toEqual([[row.id], [row.id]]);
  });
});

describe("sending", () => {
  it("sends the outbox in order and empties it; the server holds each thought once", async () => {
    const server = new FakeServer();
    const { store, sync } = await device(server);
    const rows = [];
    for (let i = 0; i < 250; i++) rows.push(await write(store, `Thought ${i}.`));
    await store.editThought(rows[0]!.id, { body: "Thought 0, edited." });
    await sync.kick();
    expect(await store.outbox(1)).toEqual([]);
    expect(server.thoughts.size).toBe(250);
    // In batches of a hundred, in the order they were made.
    expect(server.calls.apply).toBe(3);
    expect(
      server.received.map((op) => (op.kind === "thought.create" ? op.thought.id : op.id)),
    ).toEqual([...ids(rows), rows[0]!.id]);
    // The device now has the server's versions, seq and all.
    expect(await rowsOf(store)).toEqual(onServer(server));
    expect((await store.all()).every((row) => row.seq > 0)).toBe(true);
    expect(await store.status()).toEqual({
      unsent: 0,
      refused: 0,
      unpacking: false,
      signedOut: false,
    });
  });

  it("with no network, waits a second, then twice as long each time up to five minutes, and loses nothing", async () => {
    expect([1, 2, 3, 4, 9, 10, 30].map(backoffMs)).toEqual([
      1000, 2000, 4000, 8000, 256_000, 300_000, 300_000,
    ]);
    const server = new FakeServer();
    server.offline = true;
    const { store, sync, waits } = await device(server);
    const row = await write(store, "Written in a tunnel.");
    await sync.kick();
    await sync.kick();
    await sync.kick();
    expect(waits).toEqual([1000, 2000, 4000]);
    expect(await store.outbox(10)).toHaveLength(1);
    server.offline = false;
    await sync.kick();
    expect(await store.outbox(10)).toEqual([]);
    expect([...server.thoughts.keys()]).toEqual([row.id]);
    // And the count of failures starts again.
    server.offline = true;
    await write(store, "Another tunnel.");
    await sync.kick();
    expect(waits.at(-1)).toBe(1000);
  });

  it("an answer lost on the way back does not make a thought twice", async () => {
    const server = new FakeServer();
    const { store, sync } = await device(server);
    const row = await write(store, "Sent, and the answer never came.");
    await store.editThought(row.id, { body: "Sent and edited, and the answer never came." });
    server.loseNextAnswer = true;
    await sync.kick();
    // The server did the work; the device does not know, and still holds both operations.
    expect(server.thoughts.get(row.id)).toMatchObject({ revision: 2 });
    expect(await store.outbox(10)).toHaveLength(2);
    await sync.kick();
    expect(await store.outbox(10)).toEqual([]);
    expect(server.received).toHaveLength(4);
    expect(server.thoughts.size).toBe(1);
    expect(server.thoughts.get(row.id)).toMatchObject({ revision: 2, edit_conflict: false });
    expect(server.revisions).toHaveLength(1);
  });

  it("an operation the server refuses goes to the dead letters with the reason, and the rest are sent", async () => {
    const server = new FakeServer();
    const { store, sync } = await device(server);
    const good = await write(store, "Before.");
    const bad = await write(store, "   ");
    const after = await write(store, "After.");
    await sync.kick();
    expect([...server.thoughts.keys()].sort()).toEqual([good.id, after.id].sort());
    expect(await store.outbox(10)).toEqual([]);
    const [letter] = await store.deadLetters();
    expect(letter).toMatchObject({ target: bad.id, code: "23514", op: { kind: "thought.create" } });
    // The thought itself is still on the device: the owner's words are never dropped.
    expect(await store.get(bad.id)).toBeDefined();
    expect(await store.status()).toMatchObject({ unsent: 0, refused: 1 });

    // Put right and sent again, under a new name, it goes through.
    const op = letter!.op as Extract<Op, { kind: "thought.create" }>;
    await store.retryDeadLetter(letter!.n, {
      ...op,
      thought: { ...op.thought, body: "With words this time." },
    });
    expect(await store.deadLetters()).toEqual([]);
    await sync.kick();
    expect(server.thoughts.has(bad.id)).toBe(true);
    expect(server.received.at(-1)!.op_id).not.toBe(op.op_id);
  });

  it("a call that is not accepted at all is taken apart to find the operation to blame", async () => {
    const server = new FakeServer();
    const { store, sync } = await device(server);
    const rows = [
      await write(store, "One."),
      await write(store, "Two."),
      await write(store, "Three."),
    ];
    server.poison = (await store.outbox(10))[1]!.op.op_id;
    await sync.kick();
    expect([...server.thoughts.keys()].sort()).toEqual([rows[0]!.id, rows[2]!.id].sort());
    expect((await store.deadLetters()).map((letter) => [letter.target, letter.message])).toEqual([
      [rows[1]!.id, "The operation could not be read"],
    ]);
  });

  it("signed out, the outbox is kept and the app can say how much is waiting", async () => {
    const server = new FakeServer();
    server.signedOut = true;
    const { store, sync, waits } = await device(server);
    await write(store, "One.");
    await write(store, "Two.");
    await sync.kick();
    expect(await store.status()).toMatchObject({ unsent: 2, signedOut: true });
    expect(waits).toEqual([]);
    server.signedOut = false;
    await sync.kick();
    expect(await store.status()).toMatchObject({ unsent: 0, signedOut: false });
    expect(server.thoughts.size).toBe(2);
  });

  it("two engines on one store (two tabs) send nothing twice when only one runs at a time", async () => {
    const server = new FakeServer();
    const tab = await device(server, { name: "shared" });
    const other = await device(server, { name: "shared", factory: tab.factory });
    for (let i = 0; i < 30; i++) await write(i % 2 ? tab.store : other.store, `Thought ${i}.`);
    // The leader's engine is the only one that is ever kicked (the lock, in the app).
    await tab.sync.kick();
    expect(server.received).toHaveLength(30);
    expect(new Set(server.received.map((op) => op.op_id)).size).toBe(30);
    expect(await other.store.outbox(1)).toEqual([]);
    expect(await other.store.count()).toBe(30);
  });
});

describe("pulling", () => {
  it("a first sync brings today first and the oldest last, then goes on by seq", async () => {
    const server = new FakeServer();
    const writer = await device(server);
    const day = Date.parse("2026-01-01T09:00:00Z");
    for (let i = 0; i < 23; i++) await write(writer.store, `Day ${i}.`, day + i * 86_400_000);
    await writer.sync.kick();

    const fresh = await device(server, { page: 5 });
    const arrivals: number[] = [];
    fresh.store.onChange(
      () =>
        void fresh.store
          .latest(1)
          .then(([row]) => arrivals.push(Number(row?.body.match(/\d+/)?.[0]))),
    );
    expect((await fresh.store.status()).unpacking).toBe(true);
    await fresh.sync.kick();
    // From the first page on, the newest thought on the device is the newest there is.
    expect(new Set(arrivals)).toEqual(new Set([22]));
    expect(server.calls.pullInitial).toBeGreaterThanOrEqual(5);
    expect(await rowsOf(fresh.store)).toEqual(onServer(server));
    expect((await fresh.store.status()).unpacking).toBe(false);

    // After that only what changes is asked for.
    const before = { ...server.calls };
    const late = await write(writer.store, "Late.");
    await writer.sync.kick();
    await fresh.sync.kick();
    expect(server.calls.pullInitial).toBe(before.pullInitial);
    expect((await fresh.store.get(late.id))?.body).toBe("Late.");
  });

  it("what is written elsewhere while a first sync unpacks is not missed", async () => {
    const server = new FakeServer();
    const writer = await device(server);
    for (let i = 0; i < 12; i++)
      await write(writer.store, `Old ${i}.`, Date.parse("2020-01-01T00:00:00Z") + i * 1000);
    await writer.sync.kick();
    const fresh = await device(server, { page: 4 });
    const transport = server.transport();
    let pages = 0;
    const slow = new Sync(
      fresh.store,
      {
        ...transport,
        pullInitial: async (before, limit) => {
          // After the first page, the other device edits a thought that page already brought.
          if (pages++ === 1) {
            const newest = (await writer.store.latest(1))[0]!;
            await writer.store.editThought(newest.id, { body: "Edited meanwhile." });
            await writer.sync.kick();
          }
          return transport.pullInitial(before, limit);
        },
      },
      { page: 4 },
    );
    await slow.kick();
    expect(await rowsOf(fresh.store)).toEqual(onServer(server));
    expect((await fresh.store.latest(1))[0]!.body).toBe("Edited meanwhile.");
  });

  it("an interrupted first sync goes on from where it was", async () => {
    const server = new FakeServer();
    const writer = await device(server);
    for (let i = 0; i < 20; i++)
      await write(writer.store, `Thought ${i}.`, Date.parse("2024-01-01T00:00:00Z") + i * 1000);
    await writer.sync.kick();
    const fresh = await device(server, { page: 5, name: "interrupted" });
    const transport = server.transport();
    let calls = 0;
    const flaky = new Sync(
      fresh.store,
      {
        ...transport,
        pullInitial: (before, limit) =>
          ++calls === 3
            ? Promise.reject(new Error("the tunnel"))
            : transport.pullInitial(before, limit),
      },
      { page: 5, later: () => {} },
    );
    await flaky.kick();
    expect(await fresh.store.count()).toBe(10);
    expect((await fresh.store.status()).unpacking).toBe(true);
    const asked = server.calls.pullInitial;
    await fresh.sync.kick();
    expect(await fresh.store.count()).toBe(20);
    // Two pages were kept; only the other two (and the empty one that ends it) were asked for.
    expect(server.calls.pullInitial - asked).toBeLessThanOrEqual(3);
  });

  it("a thought with an operation waiting keeps the device's version until the server has answered", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    const desk = await device(server);
    const row = await write(phone.store, "As first written.");
    await phone.sync.kick();
    await desk.sync.kick();

    // The desk edits and sends. The phone edits offline, then hears of the desk's edit.
    await desk.store.editThought(row.id, { body: "The desk's words." });
    await desk.sync.kick();
    await phone.store.editThought(row.id, { body: "The phone's words." });
    const pulling = new Sync(
      phone.store,
      { ...server.transport(), apply: () => Promise.reject(new Error("no way out")) },
      { later: () => {} },
    );
    await pulling.kick();
    // It came in, and did not overwrite what the phone's owner has just typed.
    expect((await phone.store.get(row.id))?.body).toBe("The phone's words.");

    await phone.sync.kick();
    await desk.sync.kick();
    // Both versions survive: one current, one a revision; and the thought is marked.
    const expected = { body: "The phone's words.", revision: 3, edit_conflict: true };
    expect(server.thoughts.get(row.id)).toMatchObject(expected);
    expect(await phone.store.get(row.id)).toMatchObject(expected);
    expect(await desk.store.get(row.id)).toMatchObject(expected);
    expect(server.revisions.map((r) => r.body)).toEqual(["As first written.", "The desk's words."]);
  });

  it("after a refused edit the device takes the server's version; the words are in the dead letters", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    const desk = await device(server);
    const row = await write(phone.store, "Soon purged.");
    await phone.sync.kick();
    await desk.sync.kick();
    await desk.store.deleteThought(row.id);
    await desk.sync.kick();
    server.purge(row.id);
    // The phone, not having heard, edits a thought that is no longer anywhere.
    await phone.store.editThought(row.id, { body: "Edited after it was purged." });
    await phone.sync.kick();
    expect(await phone.store.get(row.id)).toBeUndefined();
    expect(
      (await phone.store.deadLetters()).map((letter) => [
        letter.code,
        (letter.op as Extract<Op, { kind: "thought.edit" }>).changes.body,
      ]),
    ).toEqual([["P0002", "Edited after it was purged."]]);
  });

  it("a thousand thoughts written offline on each of two devices: both, and the server, end with the same two thousand", async () => {
    const server = new FakeServer();
    server.offline = true;
    const phone = await device(server);
    const desk = await device(server);
    const start = Date.parse("2026-06-01T00:00:00Z");
    for (let i = 0; i < 1000; i++) {
      await write(phone.store, `Phone ${i}. #phone`, start + i * 60_000);
      await write(desk.store, `Desk ${i}. #desk`, start + i * 60_000 + 30_000);
    }
    await phone.sync.kick();
    expect(server.thoughts.size).toBe(0);
    server.offline = false;
    await Promise.all([phone.sync.kick(), desk.sync.kick()]);
    await Promise.all([phone.sync.kick(), desk.sync.kick()]);

    expect(server.thoughts.size).toBe(2000);
    expect(server.applied.size).toBe(2000);
    const truth = onServer(server);
    expect(await rowsOf(phone.store)).toEqual(truth);
    expect(await rowsOf(desk.store)).toEqual(truth);
    // The same order on both: newest first, the two devices' thoughts interleaved.
    const newest = (await phone.store.latest(4)).map((row) => row.body);
    expect(newest).toEqual([
      "Desk 999. #desk",
      "Phone 999. #phone",
      "Desk 998. #desk",
      "Phone 998. #phone",
    ]);
    expect((await desk.store.latest(4)).map((row) => row.body)).toEqual(newest);
    expect(await phone.store.status()).toEqual({
      unsent: 0,
      refused: 0,
      unpacking: false,
      signedOut: false,
    });
  }, 60_000);
});

describe("the local store's versions", () => {
  it("a store of every earlier version is upgraded with every thought and unsent operation in it", async () => {
    // From nothing: the first version makes every store.
    const factory = new IDBFactory();
    const fresh = await openDatabase("fresh", DB_VERSION, upgrade, factory);
    expect([...fresh.objectStoreNames].sort()).toEqual(Object.values(STORES).sort());
    fresh.close();

    for (let version = 1; version < DB_VERSION; version++) {
      const name = `from-${version}`;
      const old = await openDatabase(
        name,
        version,
        (db, tx, from) => upgrade(db, tx, from, version),
        factory,
      );
      await transact(old, [STORES.thoughts, STORES.outbox], "readwrite", (stores) => {
        stores[STORES.thoughts]!.put({
          id: "0190a0c0-0000-7000-8000-000000000001",
          body: "Kept.",
          written_at: "2026-01-01T00:00:00.000Z",
          local_date: "2026-01-01",
          deleted_at: null,
        });
        stores[STORES.outbox]!.add({
          op: {
            op_id: "0190a0c0-0000-7000-8000-00000000000a",
            kind: "thought.delete",
            id: "0190a0c0-0000-7000-8000-000000000001",
          },
          target: "0190a0c0-0000-7000-8000-000000000001",
          at: "2026-01-01T00:00:00.000Z",
        });
      });
      old.close();
      const store = await Store.open({ name, factory });
      open.push(store);
      expect(
        (await store.all()).map((row) => row.body),
        `from version ${version}`,
      ).toEqual(["Kept."]);
      expect(
        (await store.outbox(10)).map((entry) => entry.op.kind),
        `from version ${version}`,
      ).toEqual(["thought.delete"]);
    }
  });

  it("keys are what the stores were made with", async () => {
    const factory = new IDBFactory();
    const db = await openDatabase("keys", DB_VERSION, upgrade, factory);
    const made = await transact(
      db,
      [STORES.thoughts, STORES.outbox],
      "readonly",
      async (stores) => ({
        indexes: [...stores[STORES.thoughts]!.indexNames].sort(),
        key: stores[STORES.outbox]!.keyPath,
        auto: stores[STORES.outbox]!.autoIncrement,
        none: await request(stores[STORES.thoughts]!.count()),
      }),
    );
    expect(made).toEqual({
      indexes: ["deleted_at", "local_date", "place_id", "reply_to", "written_at"],
      key: "n",
      auto: true,
      none: 0,
    });
    db.close();
  });
});
