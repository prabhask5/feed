// What the sheets show, read from the device (spec 23).
import type { DeadLetter, Revision, Store, ThoughtRow } from "@feed/local";
import { type Entry, entryOf, layOut } from "@feed/shared/edition/paper";
import { longDate, weekdayName } from "@feed/shared/edition/words";
import { dayNumber } from "@feed/shared/time";
import { countDays } from "@/lib/client/back";
import { journal } from "@/lib/client/journal";
import { placeNames } from "@/lib/client/place-names";

/** A paper as it is shown. */
export interface Paper {
  day: string;
  entries: Entry[];
  /** The paper that shows under this one, and the day after it, when there are any. */
  before?: { day: string; label: string; count: number };
  after?: string;
}

const entries = async (rows: ThoughtRow[]): Promise<Entry[]> => {
  const names = await placeNames();
  return rows.map((row) => entryOf(row, names));
};

/** Thoughts by their ids, in that order; one that has gone since is left out. */
export async function readEntries(ids: string[]): Promise<Entry[]> {
  return entries(await (await journal()).many(ids));
}

export async function readPaper(day: string, today: string): Promise<Paper> {
  const store = await journal();
  const [rows, before, after] = await Promise.all([
    store.day(day),
    store.neighbour(day, -1),
    store.neighbour(day, 1),
  ]);
  return {
    day,
    entries: await entries(rows),
    ...(before
      ? {
          before: {
            day: before,
            label:
              dayNumber(before) === dayNumber(today) - 1
                ? `Yesterday, ${weekdayName(before)}`
                : longDate(before) +
                  (before.slice(0, 4) === day.slice(0, 4) ? "" : ` ${before.slice(0, 4)}`),
            count: (await store.idsOf(before)).length,
          },
        }
      : {}),
    ...(after && after <= today ? { after } : {}),
  };
}

export interface Told {
  entry: Entry;
  row: ThoughtRow;
  revisions: Revision[];
  /** What the server would not take about it, with the reason. */
  refused?: DeadLetter;
}

export async function readStory(id: string): Promise<Told | undefined> {
  const store = await journal();
  const row = await store.get(id);
  if (!row) return undefined;
  const [entry] = (await entries([row])) as [Entry];
  const letter = (await store.deadLetters()).find((each) => each.target === id);
  return {
    entry,
    row,
    revisions: row.revision > 1 ? await store.revisions(id) : [],
    ...(letter ? { refused: letter } : {}),
  };
}

export interface Month {
  /** `YYYY-MM`. */
  month: string;
  days: { day: string; count: number }[];
  count: number;
}

/** Every day that has a paper, by month, the newest first. */
export async function readMonths(): Promise<Month[]> {
  const counts = await countDays();
  const months = new Map<string, Month>();
  for (const [day, count] of counts.sort(([a], [b]) => (a < b ? 1 : -1))) {
    const key = day.slice(0, 7);
    const month = months.get(key) ?? { month: key, days: [], count: 0 };
    month.days.push({ day, count });
    month.count += count;
    months.set(key, month);
  }
  return [...months.values()];
}

/** The first words of each day's lead, for a month's papers. */
export async function readLeads(store: Store, month: string): Promise<Map<string, string>> {
  const rows = await store.between(`${month}-01`, `${month}-31`);
  const days = new Map<string, Entry[]>();
  const names = new Map<string, string>();
  for (const row of rows) {
    const day = days.get(row.local_date);
    if (day) day.push(entryOf(row, names));
    else days.set(row.local_date, [entryOf(row, names)]);
  }
  return new Map([...days].map(([day, all]) => [day, layOut(all).lead?.body.slice(0, 120) ?? ""]));
}
