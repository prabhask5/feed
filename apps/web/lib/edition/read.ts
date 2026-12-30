// What the sheets show, read from the device (spec 23).
import type { Correction, DeadLetter, Revision, Store, ThoughtRow } from "@feed/local";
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
                : before.slice(0, 4) === day.slice(0, 4)
                  ? longDate(before)
                  : // (With its year it has room for no weekday.)
                    `${longDate(before).split(", ")[1]} ${before.slice(0, 4)}`,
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
  /** Whether it is the one that leads its day now. */
  leads: boolean;
  /** Its correction, when that was begun and Feed was closed on it. */
  begun?: Correction;
  /** What the server would not take about it, with the reason. */
  refused?: DeadLetter;
}

export async function readStory(id: string): Promise<Told | undefined> {
  const store = await journal();
  const row = await store.get(id);
  if (!row) return undefined;
  const [entry] = (await entries([row])) as [Entry];
  const day = await entries(await store.day(row.local_date));
  const begun = await store.correction();
  const letter = (await store.deadLetters()).find((each) => each.target === id);
  return {
    entry,
    row,
    revisions: row.revision > 1 ? await store.revisions(id) : [],
    leads: layOut(day).lead?.id === id,
    ...(begun?.id === id ? { begun } : {}),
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
  const days = new Map<string, ThoughtRow[]>();
  for (const row of rows) {
    const day = days.get(row.local_date);
    if (day) day.push(row);
    else days.set(row.local_date, [row]);
  }
  return new Map([...days].map(([day, all]) => [day, firstWords(all)]));
}
/** (Of a day that cannot be read there are none, and the others of its month have theirs.) */
function firstWords(rows: ThoughtRow[]): string {
  try {
    const names = new Map<string, string>();
    return layOut(rows.map((row) => entryOf(row, names))).lead?.body.slice(0, 120) ?? "";
  } catch {
    return "";
  }
}

/** How a paper that is on show differs from what it is now. `mine` were printed on this page. */
export function changes(was: Paper, is: Paper, mine: Set<string>) {
  const had = new Map(was.entries.map(({ id, body }) => [id, body]));
  const has = new Set(is.entries.map(({ id }) => id));
  return {
    isEmpty: had.size === 0,
    come: [...has].filter((id) => !had.has(id) && !mine.has(id)),
    gone: [...had.keys()].filter((id) => !has.has(id) && !mine.has(id)).length,
    /** Those that read otherwise now, and those that are new. */
    other: is.entries.filter(({ id, body }) => had.get(id) !== body).map(({ id }) => id),
  };
}

/**
 * Reads something, and while a first sync is bringing the papers in, goes on reading until it is
 * among them: what is not here yet is not shown as if it were not there at all.
 */
export async function brought<T>(
  isAway: () => boolean,
  read: () => Promise<T>,
  there: (found: T) => boolean,
): Promise<T> {
  const store = await journal();
  for (;;) {
    const found = await read();
    if (there(found) || isAway() || !(await store.status()).unpacking) return found;
    await new Promise<void>((resolve) => {
      const go = () => {
        stop();
        clearTimeout(late);
        resolve();
      };
      const stop = store.onChange(go);
      const late = setTimeout(go, 1000);
    });
  }
}
