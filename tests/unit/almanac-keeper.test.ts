// The almanac kept on the device (spec 12): after any writes, what it holds is what working
// everything out afresh would give, and only the years that changed were worked out.
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it } from "vitest";
import { AlmanacKeeper, statRow, Store, Sync, type ThoughtRow } from "@feed/local";
import { lifeStats, yearStats } from "@feed/shared/almanac";
import { rng } from "@feed/shared/rng";
import { FakeServer } from "../support/fake-server.ts";

const open: Store[] = [];
afterEach(() => {
  for (const store of open.splice(0)) store.close();
});
async function device(
  server: FakeServer,
  factory = new IDBFactory(),
  name = `almanac-${open.length}`,
) {
  const store = await Store.open({ name, factory });
  open.push(store);
  return { store, sync: new Sync(store, server.transport(), { later: () => {} }), factory, name };
}
/** Everything worked out afresh from the thoughts as the device now has them. */
async function fresh(store: Store) {
  const places = new Map((await store.places()).map((place) => [place.id, place.name]));
  const years = new Map<number, ThoughtRow[]>();
  for (const row of await store.all()) {
    if (row.deleted_at) continue;
    const year = Number(row.local_date.slice(0, 4));
    years.set(year, [...(years.get(year) ?? []), row]);
  }
  return [...years]
    .sort((a, b) => a[0] - b[0])
    .map(([year, rows]) =>
      yearStats(
        year,
        rows.map((row) => statRow(row, places)),
      ),
    );
}
const WORDS = [
  "rain",
  "coffee",
  "walked",
  "harbour",
  "thinking",
  "window",
  "garden",
  "#walk",
  "#idea",
  "quiet",
];
const at = (year: number, r: { int(n: number): number }) =>
  Date.UTC(year, r.int(12), 1 + r.int(28), r.int(24), r.int(60));

describe("the almanac on the device", () => {
  it("after any run of writes here and pulls from elsewhere, it holds what working everything out afresh gives", async () => {
    const server = new FakeServer();
    const [phone, desk] = [await device(server), await device(server)];
    const keeper = new AlmanacKeeper(phone.store);
    await keeper.open();
    expect(keeper.life()).toMatchObject({ thoughts: 0, yearsKept: 0 });
    const r = rng(9);
    const body = () => Array.from({ length: 2 + r.int(6) }, () => r.pick(WORDS)).join(" ");
    const mine: string[] = [];
    for (let step = 0; step < 200; step++) {
      const roll = r.int(12);
      const here = mine.length ? await phone.store.get(r.pick(mine)) : undefined;
      if (roll < 4 || !here) {
        const where = r.chance(0.3)
          ? { lat: 40.6782, lng: -73.9442, name: "Bushwick, New York" }
          : undefined;
        mine.push(
          (
            await phone.store.createThought({
              body: body(),
              tz: r.pick(["UTC", "Asia/Tokyo", "America/New_York"]),
              writtenAt: at(2023 + r.int(4), r),
              where,
            })
          ).id,
        );
      } else if (roll < 6) await phone.store.editThought(here.id, { body: body() });
      // Given another moment, a thought may leave one year for another.
      else if (roll === 6)
        await phone.store.editThought(here.id, {
          written_at: new Date(at(2023 + r.int(4), r)).toISOString(),
        });
      else if (roll === 7 && !here.deleted_at) await phone.store.deleteThought(here.id);
      else if (roll === 8 && here.deleted_at) await phone.store.restoreThought(here.id);
      else if (roll === 9 && here.deleted_at) await phone.store.purgeThought(here.id);
      else if (roll === 10) {
        await desk.store.createThought({ body: body(), tz: "UTC", writtenAt: at(2022, r) });
        await desk.sync.kick();
        await phone.sync.kick();
      } else await phone.sync.kick();
      if (step % 29 === 0) {
        await keeper.catchUp();
        expect(keeper.all(), `step ${step}`).toEqual(await fresh(phone.store));
      }
    }
    await keeper.catchUp();
    const now = await fresh(phone.store);
    expect(keeper.all()).toEqual(now);
    expect(keeper.life()).toEqual(lifeStats(now));
    expect(keeper.life().thoughts).toBeGreaterThan(30);

    // A place renamed: the years that have it say its new name.
    const [place] = await phone.store.places();
    await phone.store.renamePlace((place as { id: string }).id, "Home");
    await keeper.catchUp();
    expect(keeper.all()).toEqual(await fresh(phone.store));
    expect(keeper.life().home?.name).toBe("Home");
  });

  it("only the year a thought is in is worked out again, and opened again nothing is", async () => {
    const phone = await device(new FakeServer());
    for (const year of [2023, 2024, 2025]) {
      for (let i = 0; i < 5; i++)
        await phone.store.createThought({
          body: `rain in ${year}`,
          tz: "UTC",
          writtenAt: Date.UTC(year, 4, 1 + i, 12),
        });
    }
    const keeper = new AlmanacKeeper(phone.store);
    await keeper.open();
    expect(keeper.worked).toEqual([2023, 2024, 2025]);
    expect(await keeper.catchUp()).toEqual([]);
    const one = await phone.store.createThought({
      body: "one more",
      tz: "UTC",
      writtenAt: Date.UTC(2024, 7, 9, 12),
    });
    expect(await keeper.catchUp()).toEqual([2024]);
    expect(keeper.year(2024)?.thoughts).toBe(6);
    // Moved to another year: both years are worked out, the one it left and the one it joined.
    await phone.store.editThought(one.id, {
      written_at: new Date(Date.UTC(2023, 7, 9, 12)).toISOString(),
    });
    expect(await keeper.catchUp()).toEqual([2023, 2024]);
    expect([keeper.year(2023)?.thoughts, keeper.year(2024)?.thoughts]).toEqual([6, 5]);

    // The app is closed and opened: the years are read back, and none is worked out.
    phone.store.close();
    const again = await Store.open({ name: phone.name, factory: phone.factory });
    open.push(again);
    const second = new AlmanacKeeper(again);
    await second.open();
    expect(second.worked).toEqual([]);
    expect(second.all()).toEqual(keeper.all());
  });
});
