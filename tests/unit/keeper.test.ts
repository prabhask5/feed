// The search index kept on the device (spec 11): it learns what changes and nothing else,
// and opening it again reads it back without reading the journal.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SearchKeeper, searchRow, Store, Sync, type ThoughtRow } from "@feed/local";
import { rng } from "@feed/shared/rng";
import { SearchIndex } from "@feed/shared/search/index";
import { parseQuery } from "@feed/shared/search/query";
import { FakeServer } from "../support/fake-server.ts";

const open: Store[] = [];
afterEach(() => {
  for (const store of open.splice(0)) store.close();
});
async function device(
  server: FakeServer,
  factory = new IDBFactory(),
  name = `keeper-${open.length}`,
) {
  const store = await Store.open({ name, factory });
  open.push(store);
  const sync = new Sync(store, server.transport(), { later: () => {} });
  return { store, sync, factory, name };
}

const WORDS = [
  "rain",
  "coffee",
  "walked",
  "café",
  "thinking",
  "window",
  "train",
  "letter",
  "garden",
  "#walk",
  "#idea",
  "quiet",
  "morning",
];
const QUERIES = [
  "rain",
  "caf",
  "thinkng",
  '"rain coffee"',
  "#walk",
  "-rain",
  "walk -#idea",
  "at:home",
  "bush",
  "is:pinned",
  "has:place",
  "in:2026",
  "zzz",
  "",
];
const BUSHWICK = { lat: 40.6782, lng: -73.9442, name: "Bushwick, New York" };

/** What an index made from scratch, from the thoughts as the device now has them, answers. */
async function scratch(store: Store) {
  const places = new Map((await store.places()).map((place) => [place.id, place.name]));
  const index = new SearchIndex();
  for (const row of await store.all()) if (!row.deleted_at) index.add(searchRow(row, places));
  return (text: string) => index.search(parseQuery(text), { limit: Infinity });
}
const same = async (keeper: SearchKeeper, store: Store) => {
  const fresh = await scratch(store);
  for (const text of QUERIES) {
    const [kept, made] = [keeper.search(text, { limit: Infinity }), fresh(text)];
    expect([kept.total, kept.ids], text).toEqual([made.total, made.ids]);
  }
};

describe("the search index on the device", () => {
  it("after any run of writes here and pulls from elsewhere, it is the index that would be made from scratch", async () => {
    const server = new FakeServer();
    const [phone, desk] = [await device(server), await device(server)];
    const keeper = new SearchKeeper(phone.store);
    await keeper.open();
    expect([keeper.opened, keeper.size]).toEqual(["made", 0]);
    const r = rng(5);
    const body = () => Array.from({ length: 3 + r.int(5) }, () => r.pick(WORDS)).join(" ");
    const mine: ThoughtRow[] = [];
    for (let step = 0; step < 220; step++) {
      const roll = r.int(12);
      const one = mine.length ? r.pick(mine) : undefined;
      const here = await phone.store.get(one?.id ?? "");
      if (roll < 4 || !here) {
        mine.push(
          await phone.store.createThought({
            body: body(),
            tz: "UTC",
            writtenAt: Date.parse("2026-03-01T10:00:00Z") + step * 3_600_000,
            where: r.chance(0.3) ? BUSHWICK : undefined,
          }),
        );
      } else if (roll < 6) await phone.store.editThought(here.id, { body: body() });
      else if (roll === 6 && !here.deleted_at) await phone.store.deleteThought(here.id);
      else if (roll === 7 && here.deleted_at) await phone.store.restoreThought(here.id);
      else if (roll === 8) await phone.store.pinThought(here.id, !here.pinned);
      else if (roll === 9 && here.deleted_at) await phone.store.purgeThought(here.id);
      else if (roll === 10) {
        // Written on another device, and pulled.
        await desk.store.createThought({
          body: body(),
          tz: "UTC",
          writtenAt: Date.parse("2025-11-01T10:00:00Z") + step * 3_600_000,
        });
        await desk.sync.kick();
        await phone.sync.kick();
      } else await phone.sync.kick();
      if (step % 37 === 0) {
        await keeper.catchUp();
        await same(keeper, phone.store);
      }
    }
    expect(await keeper.catchUp()).toBe(true);
    await same(keeper, phone.store);
    expect(keeper.size).toBeGreaterThan(40);
    // Nothing has changed: there is nothing to learn.
    expect(await keeper.catchUp()).toBe(false);

    // A place renamed: its thoughts are found under the new name, and no longer the old.
    const [place] = await phone.store.places();
    await phone.store.renamePlace((place as { id: string }).id, "Home");
    expect(await keeper.catchUp()).toBe(true);
    await same(keeper, phone.store);
    expect(keeper.search("at:home").total).toBeGreaterThan(0);
    expect(keeper.search("at:bushwick").total).toBe(0);
  });

  it("opened again it is read back, and no thought is read to do it", async () => {
    const server = new FakeServer();
    const phone = await device(server);
    for (let i = 0; i < 30; i++)
      await phone.store.createThought({ body: `rain on day ${i} #walk`, tz: "UTC" });
    const first = new SearchKeeper(phone.store);
    await first.open();
    expect(first.opened).toBe("made");
    const before = first.search("rain", { limit: Infinity });
    expect(before.total).toBe(30);

    // The app is closed and opened; meanwhile nothing, and then one thought more.
    phone.store.close();
    const again = await Store.open({ name: phone.name, factory: phone.factory });
    open.push(again);
    const reads = [
      vi.spyOn(again, "livePage"),
      vi.spyOn(again, "all"),
      vi.spyOn(again, "between"),
      vi.spyOn(again, "many"),
    ];
    const second = new SearchKeeper(again);
    await second.open();
    expect(second.opened).toBe("read");
    expect(second.search("rain", { limit: Infinity })).toEqual(before);
    await again.createThought({ body: "rain again", tz: "UTC" });
    expect(await second.catchUp()).toBe(true);
    expect(second.search("rain").total).toBe(31);
    for (const read of reads) expect(read).not.toHaveBeenCalled();

    // And a third time: the one more thought was written down with the rest.
    const third = new SearchKeeper(again);
    await third.open();
    expect([third.opened, third.search("rain").total]).toEqual(["read", 31]);
  });

  it("takes in a first sync that arrives after it was made, though those pages carry no number", async () => {
    const server = new FakeServer();
    const desk = await device(server);
    for (let i = 0; i < 120; i++)
      await desk.store.createThought({ body: `heron number ${i}`, tz: "UTC" });
    await desk.sync.kick();
    // A new device: search is opened before anything has arrived, and then the journal does.
    const phone = await device(server);
    const keeper = new SearchKeeper(phone.store);
    await keeper.open();
    expect(keeper.size).toBe(0);
    await phone.sync.kick();
    expect((await phone.store.all()).every((row) => row.changed === undefined)).toBe(true);
    expect(await keeper.catchUp()).toBe(true);
    expect(keeper.search("heron").total).toBe(120);
    await same(keeper, phone.store);
    // What is written after the first sync is numbered as before.
    await phone.store.editThought((await phone.store.all())[0]!.id, {
      body: "an egret, after all",
    });
    await keeper.catchUp();
    expect([keeper.search("heron").total, keeper.search("egret").total]).toEqual([119, 1]);
  });
});
