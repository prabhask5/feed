// The on-device store and the sync engine (spec 06), against a server in memory that keeps
// the real one's rules and fails the way a network does.
import { keepSketch } from "@feed/local/kept";
import { placesNear, placeThought } from "@feed/local/places";
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it } from "vitest";
import {
  bringIn,
  DEFAULT_SETTINGS,
  SAME_PLACE_M,
  backoffMs,
  DB_VERSION,
  mortal,
  type Op,
  openDatabase,
  request,
  Store,
  STORES,
  supabaseTransport,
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

  it("keeps a thought that was begun and not stamped, on the device alone", async () => {
    const server = new FakeServer();
    const first = await device(server, { name: "drafted" });
    expect(await first.store.draft()).toBe("");
    await first.store.saveDraft("Half a thou");
    await first.store.saveDraft("Half a thought, and then the app was closed");
    expect(await first.store.outbox(10)).toEqual([]);
    first.store.close();
    const again = await device(server, { name: "drafted", factory: first.factory });
    expect(await again.store.draft()).toBe("Half a thought, and then the app was closed");
    // Stamped, it is a thought, and in the same breath no longer a draft.
    await again.store.createThought(
      { body: "Half a thought, finished.", tz: "UTC" },
      { fromDraft: true },
    );
    expect(await again.store.draft()).toBe("");
    await again.store.saveDraft("Another begun.");
    await write(again.store, "Written some other way: the draft stays.");
    expect(await again.store.draft()).toBe("Another begun.");
    await again.store.saveDraft("");
    expect(await again.store.draft()).toBe("");
    await again.sync.kick();
    // Only the two thoughts were sent: a draft is the device's own.
    expect(server.received.map((op) => op.kind)).toEqual(["thought.create", "thought.create"]);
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
      server.received.map((op) =>
        op.kind === "thought.create" ? op.thought.id : "id" in op ? op.id : "",
      ),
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

  it("a request that is never answered ends by itself, or with the network, and the rest goes on after it", async () => {
    // As a browser does it: nothing comes, and the promise settles only when it is ended.
    const silent: typeof fetch = (_input, init) =>
      new Promise((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(new DOMException("", "AbortError"))),
      );
    const access = () =>
      Promise.resolve({ url: "https://x.example.com", anonKey: "k", token: "t", expiresAt: 0 });
    for (const end of ["the limit", "the network"]) {
      const net = mortal(silent, end === "the limit" ? 20 : 60_000);
      const { store } = await device(new FakeServer());
      await write(store, "Between two networks.");
      const waits: number[] = [];
      const sync = new Sync(store, supabaseTransport(access, net.fetch), {
        later: (_run, ms) => waits.push(ms),
      });
      const run = sync.kick();
      if (end === "the network") {
        await new Promise((resolve) => setTimeout(resolve, 20));
        net.cut();
      }
      await run;
      expect(waits, end).toEqual([1000]);
      expect(await store.outbox(10), end).toHaveLength(1);
    }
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

describe("a thought with a drawing", () => {
  it("keeps the drawing with the thought, sends it first, and another device learns of it without its strokes", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    const desk = await device(server);
    const row = await phone.store.createThought({
      body: "The cat, asleep.",
      tz: "UTC",
      sketch: { data: "1AAEAAAUyAQ", aspect: "landscape" },
    });
    expect(row.sketch_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await phone.store.sketch(row.sketch_id as string)).toEqual({
      id: row.sketch_id,
      data: "1AAEAAAUyAQ",
      aspect: "landscape",
    });
    // Two operations for one thought, the drawing before the thought that points at it.
    expect((await phone.store.outbox(10)).map((entry) => [entry.op.kind, entry.target])).toEqual([
      ["sketch.create", row.id],
      ["thought.create", row.id],
    ]);
    await phone.sync.kick();
    expect(server.sketches.get(row.sketch_id as string)).toMatchObject({
      data: "1AAEAAAUyAQ",
      aspect: "landscape",
    });
    expect(server.thoughts.get(row.id)?.sketch_id).toBe(row.sketch_id);
    // The phone still has its strokes after the server's version of the row has come back.
    expect((await phone.store.sketch(row.sketch_id as string))?.data).toBe("1AAEAAAUyAQ");

    await desk.sync.kick();
    expect((await desk.store.get(row.id))?.sketch_id).toBe(row.sketch_id);
    expect(await desk.store.sketch(row.sketch_id as string)).toEqual({
      id: row.sketch_id,
      aspect: "landscape",
    });
    // Fetched when it is looked at, and kept.
    await desk.store.saveSketch({
      id: row.sketch_id as string,
      data: "1AAEAAAUyAQ",
      aspect: "landscape",
    });
    await write(desk.store, "Another thought, and another pull.");
    await desk.sync.kick();
    await phone.sync.kick();
    await desk.sync.kick();
    expect((await desk.store.sketch(row.sketch_id as string))?.data).toBe("1AAEAAAUyAQ");
  });
});

describe("places", () => {
  const brooklyn = {
    lat: 40.678234567,
    lng: -73.944212345,
    accuracy_m: 20,
    name: "Bushwick, New York",
  };
  /** A spot `metres` north of another. */
  const north = <T extends { lat: number }>(of: T, metres: number): T => ({
    ...of,
    lat: of.lat + metres / 111_195,
  });

  it("a thought written somewhere is given a place, made before it; thoughts within 150 m share it", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    const first = await phone.store.createThought({ body: "Here.", tz: "UTC", where: brooklyn });
    // Coordinates are kept to about a metre.
    expect([first.lat, first.lng, first.accuracy_m]).toEqual([40.67823, -73.94421, 20]);
    const [place] = await phone.store.places();
    expect(place).toMatchObject({
      id: first.place_id,
      name: "Bushwick, New York",
      lat: 40.67823,
      lng: -73.94421,
      source: "device",
    });
    expect((await phone.store.outbox(10)).map((entry) => [entry.op.kind, entry.target])).toEqual([
      ["place.create", first.id],
      ["thought.create", first.id],
    ]);

    // 140 m away is the same place, whatever the device would have called the spot; 160 m away is another.
    const near = await phone.store.createThought({
      body: "Still here.",
      tz: "UTC",
      where: { ...north(brooklyn, 140), name: "Elsewhere" },
    });
    const far = await phone.store.createThought({
      body: "Up the road.",
      tz: "UTC",
      where: { ...north(brooklyn, 160), name: "Up the road" },
    });
    expect(near.place_id).toBe(first.place_id);
    expect(far.place_id).not.toBe(first.place_id);
    expect(SAME_PLACE_M).toBe(150);
    // Between two places, the nearer one.
    const between = await phone.store.createThought({
      body: "Between.",
      tz: "UTC",
      where: { ...north(brooklyn, 100), name: "x" },
    });
    expect(between.place_id).toBe(far.place_id);
    expect(await phone.store.places()).toHaveLength(2);

    await phone.sync.kick();
    expect([...server.places.values()].map((p) => p.name).sort()).toEqual([
      "Bushwick, New York",
      "Up the road",
    ]);
    expect(server.thoughts.get(near.id)).toMatchObject({ place_id: first.place_id, lat: near.lat });
    // Another device has the places, and so the names on the stamps.
    const desk = await device(server);
    await desk.sync.kick();
    expect((await desk.store.places()).map((p) => p.name).sort()).toEqual([
      "Bushwick, New York",
      "Up the road",
    ]);
  });

  it("a thought with no fix has no place, and says nothing", async () => {
    const phone = await device(new FakeServer());
    const row = await write(phone.store, "Nowhere in particular.");
    expect([row.lat, row.lng, row.place_id]).toEqual([null, null, null]);
    expect(await phone.store.places()).toEqual([]);
  });

  it("a fix that comes after the stamp completes the thought: not an edit, and only once", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    const row = await write(phone.store, "Stamped before the fix.");
    await phone.sync.kick();
    const located = await phone.store.locateThought(row.id, brooklyn);
    expect(located).toMatchObject({ lat: 40.67823, lng: -73.94421, accuracy_m: 20, revision: 1 });
    expect(located?.place_id).toBeTruthy();
    // A second fix does not move it.
    const again = await phone.store.locateThought(row.id, {
      ...north(brooklyn, 5000),
      name: "Far away",
    });
    expect(again).toEqual(located);
    expect(await phone.store.places()).toHaveLength(1);
    await phone.sync.kick();
    expect(server.thoughts.get(row.id)).toMatchObject({
      lat: 40.67823,
      place_id: located?.place_id,
      revision: 1,
    });
    expect(server.revisions).toEqual([]);
    expect(
      await phone.store.locateThought("00000000-0000-7000-8000-000000000000", brooklyn),
    ).toBeUndefined();
  });

  it("a rename is the owner's word on every thought there, on every device", async () => {
    const server = new FakeServer();
    const [phone, desk] = [await device(server), await device(server)];
    const one = await phone.store.createThought({ body: "One.", tz: "UTC", where: brooklyn });
    await phone.store.createThought({ body: "Two.", tz: "UTC", where: north(brooklyn, 30) });
    await phone.sync.kick();
    await desk.sync.kick();
    let [heard, counted] = [0, 0];
    phone.store.onPlaces(() => heard++);
    desk.store.onPlaces(() => heard++);
    phone.store.onChange((ids) => ids === null && counted++);
    await phone.store.renamePlace(one.place_id as string, "  Home ");
    expect(await phone.store.places()).toMatchObject([{ name: "Home", source: "owner" }]);
    // Whoever draws thoughts is told that some read differently; nobody is told to count them again.
    expect([heard, counted]).toEqual([1, 0]);
    await expect(phone.store.renamePlace(one.place_id as string, "  ")).rejects.toThrow(
      "A place needs a name.",
    );
    await phone.sync.kick();
    await desk.sync.kick();
    expect(await desk.store.places()).toMatchObject([{ name: "Home", source: "owner" }]);
    // The other device was told when the rename arrived.
    expect([heard, counted]).toEqual([2, 0]);
    expect((await desk.store.all()).map((row) => row.place_id)).toEqual([
      one.place_id,
      one.place_id,
    ]);
  });

  it("fetched drawings are kept up to a size: the ones fetched longest ago are let go, and never one drawn here", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    const mine = await phone.store.createThought({
      body: "",
      tz: "UTC",
      sketch: { data: "m".repeat(400), aspect: "square" },
    });
    const fetched = (n: number) => ({
      id: `00000000-0000-7000-8000-00000000000${n}`,
      aspect: "square" as const,
      data: String(n).repeat(400),
    });
    // Room for a thousand bytes: two of four hundred fit, a third pushes the first out.
    for (const n of [1, 2, 3]) await keepSketch(phone.store, fetched(n), 1000);
    expect((await phone.store.sketch(fetched(1).id))?.data).toBeUndefined();
    expect((await phone.store.sketch(fetched(1).id))?.aspect).toBe("square");
    expect((await phone.store.sketch(fetched(2).id))?.data).toHaveLength(400);
    expect((await phone.store.sketch(fetched(3).id))?.data).toHaveLength(400);
    // Fetched again, it is the newest; and the one drawn here was never in question.
    await keepSketch(phone.store, fetched(1), 1000);
    expect((await phone.store.sketch(fetched(2).id))?.data).toBeUndefined();
    expect((await phone.store.sketch(fetched(1).id))?.data).toHaveLength(400);
    expect((await phone.store.sketch(mine.sketch_id as string))?.data).toHaveLength(400);
    // One larger than all the room is kept while it is the one being looked at.
    await keepSketch(phone.store, { ...fetched(4), data: "4".repeat(5000) }, 1000);
    expect((await phone.store.sketch(fetched(4).id))?.data).toHaveLength(5000);
    expect((await phone.store.sketch(fetched(1).id))?.data).toBeUndefined();
    expect((await phone.store.sketch(fetched(3).id))?.data).toBeUndefined();
  });

  it("the owner's choice among nearby places is the place stamped, and none is made", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    const cafe = await phone.store.createThought({ body: "Café.", tz: "UTC", where: brooklyn });
    const park = await phone.store.createThought({
      body: "Park.",
      tz: "UTC",
      where: { ...north(brooklyn, 400), name: "The park" },
    });
    await phone.store.createThought({
      body: "Far.",
      tz: "UTC",
      where: { lat: 51.5074, lng: -0.1278, name: "London, England" },
    });
    // Standing by the café: both are near, the nearer first; London is not.
    const near = await placesNear(phone.store, brooklyn.lat, brooklyn.lng);
    expect(near.map((place) => place.id)).toEqual([cafe.place_id, park.place_id]);
    // The park is chosen, though the café is the nearer: the thought is at the park, where the device is.
    const chosen = await phone.store.createThought({
      body: "By the café, thinking of the park.",
      tz: "UTC",
      where: { ...brooklyn, place_id: park.place_id as string },
    });
    expect(chosen).toMatchObject({ place_id: park.place_id, lat: 40.67823, lng: -73.94421 });
    expect(await phone.store.places()).toHaveLength(3);
    // A choice the device no longer has falls back to where it is.
    const fallen = await phone.store.createThought({
      body: "Chosen, then gone.",
      tz: "UTC",
      where: { ...brooklyn, place_id: "00000000-0000-7000-8000-000000000000" },
    });
    expect(fallen.place_id).toBe(cafe.place_id);
    await phone.sync.kick();
    expect(server.thoughts.get(chosen.id)).toMatchObject({ place_id: park.place_id });
  });

  it("a thought is moved to another place by hand: an edit that keeps the version before; one with no place is simply given it", async () => {
    const server = new FakeServer();
    const [phone, desk] = [await device(server), await device(server)];
    const here = await phone.store.createThought({ body: "Here.", tz: "UTC", where: brooklyn });
    const there = await phone.store.createThought({
      body: "There.",
      tz: "UTC",
      where: { lat: 51.5074, lng: -0.1278, name: "London, England" },
    });
    const nowhere = await write(phone.store, "Nowhere yet.");
    await phone.sync.kick();
    const moved = await placeThought(phone.store, here.id, there.place_id as string);
    // It takes the place and the place's own position: where the device was is not kept.
    expect(moved).toMatchObject({
      place_id: there.place_id,
      lat: 51.5074,
      lng: -0.1278,
      accuracy_m: null,
      revision: 2,
    });
    // The same place again is no change at all.
    expect(await placeThought(phone.store, here.id, there.place_id as string)).toMatchObject({
      revision: 2,
    });
    const given = await placeThought(phone.store, nowhere.id, there.place_id as string);
    expect(given).toMatchObject({ place_id: there.place_id, lat: 51.5074, revision: 1 });
    await expect(
      placeThought(phone.store, here.id, "00000000-0000-7000-8000-000000000000"),
    ).rejects.toThrow("There is no such place on this device.");
    await phone.sync.kick();
    await desk.sync.kick();
    expect(server.thoughts.get(here.id)).toMatchObject({ place_id: there.place_id, revision: 2 });
    expect(server.thoughts.get(nowhere.id)).toMatchObject({
      place_id: there.place_id,
      revision: 1,
    });
    expect(server.revisions.map((kept) => kept.id)).toEqual([here.id]);
    expect(await desk.store.get(here.id)).toMatchObject({ place_id: there.place_id, lat: 51.5074 });
    // A place that has forgotten where it is gives its name and no position.
    await phone.store.clearPlace(there.place_id as string);
    const bare = await write(phone.store, "At a place with no position.");
    expect(await placeThought(phone.store, bare.id, there.place_id as string)).toMatchObject({
      place_id: there.place_id,
      lat: null,
      lng: null,
    });
  });

  it("coordinates can be forgotten for a thought, or for a place and every thought there; the name stays", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    const one = await phone.store.createThought({ body: "One.", tz: "UTC", where: brooklyn });
    const two = await phone.store.createThought({
      body: "Two.",
      tz: "UTC",
      where: north(brooklyn, 30),
    });
    const other = await phone.store.createThought({
      body: "Other.",
      tz: "UTC",
      where: { lat: 51.5074, lng: -0.1278, name: "London, England" },
    });
    await phone.store.unlocateThought(other.id);
    expect(await phone.store.get(other.id)).toMatchObject({
      lat: null,
      lng: null,
      place_id: other.place_id,
      revision: 1,
    });
    await phone.store.clearPlace(one.place_id as string);
    expect((await phone.store.places()).find((p) => p.id === one.place_id)).toMatchObject({
      name: "Bushwick, New York",
      lat: null,
      lng: null,
    });
    for (const id of [one.id, two.id]) {
      expect(await phone.store.get(id)).toMatchObject({
        lat: null,
        lng: null,
        accuracy_m: null,
        place_id: one.place_id,
      });
    }
    await phone.sync.kick();
    expect([one.id, two.id, other.id].map((id) => server.thoughts.get(id)?.lat)).toEqual([
      null,
      null,
      null,
    ]);
    expect(server.places.get(one.place_id as string)).toMatchObject({
      name: "Bushwick, New York",
      lat: null,
    });
    // A place with no coordinates collects nothing new: the next thought there makes a place.
    const next = await phone.store.createThought({
      body: "Back again.",
      tz: "UTC",
      where: brooklyn,
    });
    expect(next.place_id).not.toBe(one.place_id);
  });
});

describe("the prompt deck", () => {
  it("comes with the first sync; the owner adds cards, retires any, and a thought keeps its card", async () => {
    const server = new FakeServer();
    const [phone, desk] = [await device(server), await device(server)];
    expect(await phone.store.prompts()).toEqual([]);
    await phone.sync.kick();
    const deck = await phone.store.prompts();
    expect(deck.map((card) => [card.text, card.is_builtin])).toEqual([
      ["What can you hear right now?", true],
      ["What was warm?", true],
    ]);
    const mine = await phone.store.createPrompt("  What did the harbour look like this morning?  ");
    expect(mine).toMatchObject({
      text: "What did the harbour look like this morning?",
      is_builtin: false,
    });
    await expect(phone.store.createPrompt("   ")).rejects.toThrow("A card needs some words.");
    const row = await phone.store.createThought({
      body: "Grey, and very still.",
      tz: "UTC",
      prompt_id: mine.id,
    });
    await phone.store.setSettings({ prompts: "always", retired_prompts: [deck[0]!.id] });
    expect(await phone.store.settings()).toMatchObject({
      prompts: "always",
      retired_prompts: [deck[0]!.id],
    });
    // The card is sent before the thought that was written under it.
    expect((await phone.store.outbox(10)).map((entry) => entry.op.kind)).toEqual([
      "prompt.create",
      "thought.create",
      "settings.set",
    ]);
    await phone.sync.kick();
    expect(server.thoughts.get(row.id)?.prompt_id).toBe(mine.id);
    await desk.sync.kick();
    expect((await desk.store.prompts()).map((card) => card.text).sort()).toEqual([
      "What can you hear right now?",
      "What did the harbour look like this morning?",
      "What was warm?",
    ]);
    expect(await desk.store.settings()).toMatchObject({
      prompts: "always",
      retired_prompts: [deck[0]!.id],
    });
    expect(DEFAULT_SETTINGS).toMatchObject({ prompts: "off", retired_prompts: [] });
    // And the nudge (spec 13): off, nine to nine, every day.
    expect(DEFAULT_SETTINGS).toMatchObject({
      nudges: false,
      nudge_from: 9,
      nudge_to: 21,
      nudge_days: [0, 1, 2, 3, 4, 5, 6],
    });
  });
});

describe("bringing thoughts in from a file", () => {
  const A = "0a000000-0000-8000-8000-000000000001";
  const B = "0a000000-0000-8000-8000-000000000002";
  const C = "0a000000-0000-8000-8000-000000000003";
  const batch = {
    thoughts: [
      {
        id: A,
        body: "Coffee, then rain. #porto",
        written_at: "2020-05-01T07:30:00.000Z",
        tz: "Europe/Lisbon",
        place: "Porto",
        lat: 41.149612,
        lng: -8.61,
        source: "import:csv",
        pinned: true,
      },
      {
        id: B,
        body: "",
        written_at: "2020-05-01T09:00:00.000Z",
        tz: "Europe/Lisbon",
        place: "Porto",
        sketch_id: "0b000000-0000-8000-8000-000000000001",
        prompt_id: "0c000000-0000-8000-8000-000000000001",
        reply_to: A,
        source: "app",
      },
      {
        id: C,
        body: "No place, no card that exists.",
        written_at: "2020-05-02T09:00:00.000Z",
        tz: "UTC",
        prompt_id: "0c000000-0000-8000-8000-00000000dead",
        sketch_id: "0b000000-0000-8000-8000-00000000dead",
        source: "import:markdown",
      },
    ],
    sketches: [
      { id: "0b000000-0000-8000-8000-000000000001", aspect: "square" as const, data: "1;strokes" },
    ],
    prompts: [
      { id: "0c000000-0000-8000-8000-000000000001", text: "What did the harbour look like?" },
    ],
  };

  it("adds them through the outbox with their places, drawings and cards; a second time adds nothing", async () => {
    const server = new FakeServer();
    const [phone, desk] = [await device(server), await device(server)];
    let recounts = 0;
    phone.store.onChange((ids) => void (ids === null && recounts++));
    expect(await bringIn(phone.store, batch)).toBe(3);
    expect(recounts).toBe(1);
    const [a, b, c] = await phone.store.many([A, B, C]);
    const [porto] = await phone.store.places();
    expect(porto).toMatchObject({ name: "Porto", lat: 41.149612, lng: -8.61, source: "owner" });
    expect(a).toMatchObject({
      local_date: "2020-05-01",
      lat: 41.14961,
      lng: -8.61,
      place_id: porto!.id,
      pinned: true,
      tags: ["porto"],
      source: "import:csv",
      revision: 1,
      seq: 0,
    });
    expect(b).toMatchObject({
      place_id: porto!.id,
      sketch_id: batch.sketches[0]!.id,
      prompt_id: batch.prompts[0]!.id,
      reply_to: A,
      lat: null,
    });
    // What the file did not bring is not pointed at.
    expect(c).toMatchObject({ place_id: null, sketch_id: null, prompt_id: null });
    expect((await phone.store.pinned()).map((row) => row.id)).toEqual([A]);
    expect((await phone.store.outbox(20)).map((entry) => entry.op.kind)).toEqual([
      "place.create",
      "thought.create",
      "sketch.create",
      "prompt.create",
      "thought.create",
      "thought.create",
    ]);
    // Again, and with one of them in the trash: nothing.
    await phone.store.deleteThought(C);
    expect(await bringIn(phone.store, batch)).toBe(0);
    expect(await phone.store.places()).toHaveLength(1);
    await phone.sync.kick();
    expect(await phone.store.status()).toMatchObject({ unsent: 0, refused: 0 });
    expect(server.thoughts.get(A)).toMatchObject({
      pinned: true,
      source: "import:csv",
      place_id: porto!.id,
    });
    expect(server.thoughts.get(B)).toMatchObject({ reply_to: A, sketch_id: batch.sketches[0]!.id });
    // Another device has them all, and bringing the file in there adds nothing either.
    await desk.sync.kick();
    expect(await bringIn(desk.store, batch)).toBe(0);
    expect((await desk.store.all()).map((row) => row.id).sort()).toEqual([A, B, C]);
    expect(await desk.store.liveCount()).toBe(2);
  });
});

describe("the oldest page", () => {
  it("is the date of the oldest thought that is not in the trash", async () => {
    const phone = await device(new FakeServer());
    expect(await phone.store.firstDate()).toBeUndefined();
    const old = await write(phone.store, "The oldest.", Date.parse("2019-03-14T12:00:00Z"));
    await write(phone.store, "Later.", Date.parse("2021-06-01T12:00:00Z"));
    expect(await phone.store.firstDate()).toBe("2019-03-14");
    await phone.store.deleteThought(old.id);
    expect(await phone.store.firstDate()).toBe("2021-06-01");
  });
});

describe("settings", () => {
  it("are the defaults until changed, are changed at once on the device, and reach every device", async () => {
    const server = new FakeServer();
    const [phone, desk] = [await device(server), await device(server)];
    expect(await phone.store.settings()).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.place).toBe(false);
    await phone.store.setSettings({ place: true });
    expect((await phone.store.settings()).place).toBe(true);
    expect((await phone.store.outbox(10)).map((entry) => entry.op)).toMatchObject([
      { kind: "settings.set", changes: { place: true } },
    ]);
    await phone.sync.kick();
    await desk.sync.kick();
    expect(await desk.store.settings()).toEqual({ ...DEFAULT_SETTINGS, place: true });
  });
});

describe("the trash, and earlier versions", () => {
  it("a thought thrown away is in the trash until it is restored, or deleted for good everywhere", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    const desk = await device(server);
    const one = await write(phone.store, "Thrown away and taken back.");
    const two = await write(phone.store, "Thrown away for good.");
    await phone.store.pinThought(two.id, true);
    await phone.sync.kick();
    await desk.sync.kick();

    await phone.store.deleteThought(one.id);
    // A moment later: the trash is in the order of the clock, which counts in milliseconds.
    await new Promise((resolve) => setTimeout(resolve, 3));
    await phone.store.deleteThought(two.id);
    expect((await phone.store.trash()).map((row) => row.body)).toEqual([
      "Thrown away for good.",
      "Thrown away and taken back.",
    ]);
    expect(await phone.store.latest(10)).toEqual([]);
    await phone.store.restoreThought(one.id);
    await phone.store.purgeThought(two.id);
    expect((await phone.store.trash()).map((row) => row.id)).toEqual([]);
    expect(await phone.store.get(two.id)).toBeUndefined();
    expect(await phone.store.pinned()).toEqual([]);

    await phone.sync.kick();
    await desk.sync.kick();
    expect([...server.thoughts.keys()]).toEqual([one.id]);
    expect(ids(await desk.store.all())).toEqual([one.id]);
    expect(await desk.store.pinned()).toEqual([]);
    // Purged twice, from a device that had not heard, it is still just gone.
    await desk.store.purgeThought(two.id);
    await desk.sync.kick();
    expect(await desk.store.deadLetters()).toEqual([]);
  });

  it("keeps the earlier versions of a thought once they have been fetched", async () => {
    const { store } = await device(new FakeServer());
    const id = uuidv7();
    expect(await store.revisions(id)).toEqual([]);
    const version = (revision: number, body: string) => ({
      thought_id: id,
      revision,
      body,
      written_at: "2026-05-03T14:50:00.000Z",
      replaced_at: `2026-05-0${3 + revision}T00:00:00.000Z`,
    });
    await store.saveRevisions([version(2, "Second words."), version(1, "First words.")]);
    await store.saveRevisions([
      version(1, "First words."),
      { ...version(1, "Another thought's."), thought_id: uuidv7() },
    ]);
    expect((await store.revisions(id)).map((r) => [r.revision, r.body])).toEqual([
      [1, "First words."],
      [2, "Second words."],
    ]);
  });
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
        const thought = (n: number, deleted: string | null) => ({
          id: `0190a0c0-0000-7000-8000-00000000000${n}`,
          body: deleted ? "In the trash." : `Kept ${n}.`,
          written_at: `2026-01-01T0${n}:00:00.000Z`,
          tz: "UTC",
          local_date: "2026-01-01",
          revision: 1,
          pinned: false,
          tags: [],
          deleted_at: deleted,
          // As a store of that version held it: from the second on, a thought has its page.
          ...(version >= 2 && !deleted ? { page: "2026-01-01" } : {}),
        });
        stores[STORES.thoughts]!.put(thought(1, null));
        stores[STORES.thoughts]!.put(thought(2, null));
        stores[STORES.thoughts]!.put(thought(3, "2026-01-02T00:00:00.000Z"));
        stores[STORES.outbox]!.add({
          op: {
            op_id: "0190a0c0-0000-7000-8000-00000000000a",
            kind: "thought.delete",
            id: "0190a0c0-0000-7000-8000-000000000003",
          },
          target: "0190a0c0-0000-7000-8000-000000000003",
          at: "2026-01-01T00:00:00.000Z",
        });
      });
      old.close();
      const store = await Store.open({ name, factory });
      open.push(store);
      // Every thought and every unsent operation is still there,
      expect(
        (await store.all()).map((row) => row.body),
        `from version ${version}`,
      ).toEqual(["Kept 1.", "Kept 2.", "In the trash."]);
      expect(
        (await store.outbox(10)).map((entry) => entry.op.kind),
        `from version ${version}`,
      ).toEqual(["thought.delete"]);
      // and what a later version reads by is in place: the pages, without the trash.
      expect([...(await store.dayCounts())], `from version ${version}`).toEqual([
        ["2026-01-01", 2],
      ]);
      expect(
        (await store.slice("2026-01-01", 0, 5)).map((row) => row.body),
        `from version ${version}`,
      ).toEqual(["Kept 2.", "Kept 1."]);
    }
    expect(DB_VERSION).toBeGreaterThan(1);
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
      indexes: [
        "changed",
        "deleted_at",
        "local_date",
        "page_at",
        "place_id",
        "reply_to",
        "written_at",
      ],
      key: "n",
      auto: true,
      none: 0,
    });
    db.close();
  });
});

describe("what the feed reads", () => {
  it("the pages that have thoughts, with how many, the trash left out", async () => {
    const { store } = await device(new FakeServer());
    const at = (iso: string) => Date.parse(iso);
    const a = await write(store, "Ten to midnight.", at("2026-05-03T14:50:00Z"));
    await write(store, "Ten past midnight.", at("2026-05-03T15:10:00Z"));
    const c = await write(store, "The same night, later.", at("2026-05-03T16:00:00Z"));
    await write(store, "Long before.", at("2019-01-01T00:00:00Z"));
    const gone = await write(store, "Thrown away.", at("2019-06-01T00:00:00Z"));
    await store.deleteThought(gone.id);
    expect([...(await store.dayCounts())].sort()).toEqual([
      ["2019-01-01", 1],
      ["2026-05-03", 1],
      ["2026-05-04", 2],
    ]);
    // A page's thoughts, newest first; and a run of pages.
    expect((await store.day("2026-05-04")).map((row) => row.body)).toEqual([
      "The same night, later.",
      "Ten past midnight.",
    ]);
    expect((await store.between("2019-01-01", "2026-05-03")).map((row) => row.id)).toEqual([
      a.id,
      (await store.day("2019-01-01"))[0]!.id,
    ]);
    expect(await store.day("2019-06-01")).toEqual([]);
    // A page by the piece: some of its thoughts, from a place in it, newest first.
    const long = Date.parse("2022-02-02T00:00:00Z");
    for (let i = 0; i < 30; i++) await write(store, `Piece ${i}.`, long + i * 60_000);
    const middle = (await store.day("2022-02-02"))[7]!;
    await store.deleteThought(middle.id);
    const whole = (await store.day("2022-02-02")).map((row) => row.body);
    expect(whole).toHaveLength(29);
    expect(whole).not.toContain(middle.body);
    expect((await store.slice("2022-02-02", 0, 3)).map((row) => row.body)).toEqual(
      whole.slice(0, 3),
    );
    expect((await store.slice("2022-02-02", 5, 6)).map((row) => row.body)).toEqual(
      whole.slice(5, 11),
    );
    expect((await store.slice("2022-02-02", 27, 10)).map((row) => row.body)).toEqual(
      whole.slice(27),
    );
    expect(await store.slice("2022-02-02", 40, 5)).toEqual([]);
    await store.restoreThought(middle.id);
    expect((await store.slice("2022-02-02", 7, 1)).map((row) => row.id)).toEqual([middle.id]);
    for (let i = 0; i < 30; i++)
      await store.deleteThought((await store.slice("2022-02-02", 0, 1))[0]!.id);

    // Backdated, a thought changes pages, and everyone listening is told to count again.
    const heard: (string[] | null)[] = [];
    store.onChange((ids) => heard.push(ids));
    await store.editThought(c.id, { written_at: "2026-05-01T03:00:00.000Z" });
    expect(heard).toEqual([[c.id], null]);
    expect((await store.dayCounts()).get("2026-05-04")).toBe(1);
    expect((await store.dayCounts()).get("2026-05-01")).toBe(1);
  });

  it("the pinned thoughts, kept in step with what is written here and what arrives", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    const desk = await device(server);
    const one = await write(
      phone.store,
      "Pinned on the phone.",
      Date.parse("2026-01-01T00:00:00Z"),
    );
    const two = await write(phone.store, "Pinned too.", Date.parse("2026-02-01T00:00:00Z"));
    await write(phone.store, "Not pinned.");
    await phone.store.pinThought(one.id, true);
    await phone.store.pinThought(two.id, true);
    expect((await phone.store.pinned()).map((row) => row.body)).toEqual([
      "Pinned too.",
      "Pinned on the phone.",
    ]);
    await phone.sync.kick();
    await desk.sync.kick();
    expect((await desk.store.pinned()).map((row) => row.id)).toEqual([two.id, one.id]);
    // Unpinned on one, thrown away on the other: gone from both lists.
    await desk.store.pinThought(two.id, false);
    await phone.store.deleteThought(one.id);
    await Promise.all([desk.sync.kick(), phone.sync.kick()]);
    await Promise.all([desk.sync.kick(), phone.sync.kick()]);
    expect(await phone.store.pinned()).toEqual([]);
    expect(await desk.store.pinned()).toEqual([]);
  });
});
