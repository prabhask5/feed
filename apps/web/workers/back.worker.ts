// What is counted, off the main thread (spec 23): a year for its back page, and how many thoughts
// each day of the journal has.
/// <reference lib="webworker" />
import { Store } from "@feed/local";
import { type BackPage, backPage } from "@feed/shared/edition/back-page";
import { entryOf } from "@feed/shared/edition/paper";

/** The device's store to read: the journal's, or the demo's. */
type From = { id: number; name?: string };
export type CountAsk = From & ({ year: number; today: string } | { days: true });
export interface CountedYear {
  page: BackPage;
  /** The nearest year before it with a thought in it, if there is one. */
  before: number | null;
}
export type CountAnswer = { id: number } & (
  { year: CountedYear } | { days: [string, number][] } | { error: string }
);

let store: Promise<Store> | undefined;

/** The days as they were last counted, and the number of the last change that is in them. */
let days: Map<string, number> | undefined;
let counted = 0;

const open = (name?: string) => (store ??= Store.open(name ? { name } : {}));

/**
 * Asking for every day of a lifetime takes a moment: after that, only those that changed. The device
 * itself is asked which those are. Being told of a change would not do: the page is told as well, and
 * may ask for the days before the word of it has come here.
 */
async function countDays(from: Store): Promise<Map<string, number>> {
  const all = async () => {
    // What changes while they are counted is for the next time.
    counted = await from.lastChanged();
    return (days = await from.dayCounts());
  };
  if (!days) return all();
  const touched = new Set<string>();
  for (;;) {
    const rows = await from.changedSince(counted, 1000);
    for (const row of rows) {
      touched.add(row.local_date);
      counted = Math.max(counted, row.changed ?? 0);
    }
    if (rows.length < 1000) break;
  }
  for (const day of touched) {
    const count = (await from.idsOf(day)).length;
    if (count > 0) days.set(day, count);
    else days.delete(day);
  }
  // One that is gone altogether leaves no row to say which day it was on, one that was moved does not
  // say which day it left, and the pages of a first sync come without a number.
  let sum = 0;
  for (const count of days.values()) sum += count;
  return sum === (await from.liveCount()) ? days : all();
}

async function countYear(from: Store, year: number, today: string): Promise<CountedYear> {
  const [rows, places, before] = await Promise.all([
    from.between(`${year}-01-01`, `${year}-12-31`),
    from.places(),
    from.neighbour(`${year}-01-01`, -1),
  ]);
  const names = new Map(places.map((place) => [place.id, place.name]));
  return {
    page: backPage(
      year,
      rows.map((row) => entryOf(row, names)),
      today,
    ),
    before: before ? Number(before.slice(0, 4)) : null,
  };
}

async function answer(ask: CountAsk): Promise<CountAnswer> {
  const from = await open(ask.name);
  return "days" in ask
    ? { id: ask.id, days: [...(await countDays(from))] }
    : { id: ask.id, year: await countYear(from, ask.year, ask.today) };
}

// One question after another: the days are counted once, however many ask at the same time.
let last: Promise<void> = Promise.resolve();
self.addEventListener("message", (event: MessageEvent<CountAsk>) => {
  const ask = event.data;
  last = last.then(async () => {
    self.postMessage(
      await answer(ask).catch((error: unknown) => ({ id: ask.id, error: String(error) })),
    );
  });
});
