// The journal as the server reads it for the API (spec 22): the same search index and the
// same almanac arithmetic the app runs on the device, kept in this process and brought up
// to date by seq before each answer. It is read as the caller, so row level security
// applies, and it is let go when nobody has asked for a while. The app never uses this:
// its own copy is on the device.
import type { ThoughtRow } from "@feed/local";
import { statRow } from "@feed/local/almanac";
import { searchRow } from "@feed/local/search";
import {
  definingWords,
  lifeStats,
  type LifeStats,
  newPlaces,
  type PlaceCount,
  yearStats,
  type YearStats,
} from "@feed/shared/almanac";
import { type ApiThought, THOUGHT_COLUMNS } from "@feed/shared/api";
import { drawDay } from "@feed/shared/riffle";
import { type Contents, type Order, SearchIndex, type When } from "@feed/shared/search/index";
import { highlights } from "@feed/shared/search/match";
import { parseQuery } from "@feed/shared/search/query";
import type { Caller } from "./auth";
import { ApiError } from "./http";
import { toThought } from "./thoughts";

interface Reading {
  seq: number;
  rows: Map<string, ThoughtRow>;
  places: Map<string, string>;
  index: SearchIndex;
  /** Worked out when first asked for, and again after any change. */
  years: Map<number, YearStats> | undefined;
}
interface Page {
  seq?: number;
  more: boolean;
  thoughts?: ThoughtRow[];
  places?: { id: string; name: string }[];
  tombstones?: { table: string; id: string }[];
}

const LET_GO_AFTER_MS = 10 * 60_000;
let kept: Reading | undefined;
let letGo: ReturnType<typeof setTimeout> | undefined;
/** One at a time: two callers at once read the journal once. */
let queue: Promise<unknown> = Promise.resolve();

/** For tests, and for when the owner signs out everywhere. */
export function forgetReading(): void {
  kept = undefined;
}

const failed = (what: string, message: string) =>
  new ApiError("upstream_error", `Could not read ${what}: ${message}`);

function take(reading: Reading, page: Page): void {
  let renamed = false;
  for (const place of page.places ?? []) {
    if (reading.places.get(place.id) !== place.name) renamed ||= reading.places.has(place.id);
    reading.places.set(place.id, place.name);
  }
  const put = (row: ThoughtRow) => {
    if (reading.index.has(row.id)) reading.index.remove(row.id);
    if (row.deleted_at) return void reading.rows.delete(row.id);
    reading.rows.set(row.id, row);
    reading.index.add(searchRow(row, reading.places));
  };
  for (const row of page.thoughts ?? []) put(row);
  for (const gone of page.tombstones ?? []) {
    if (gone.table !== "fd_thoughts") continue;
    if (reading.index.has(gone.id)) reading.index.remove(gone.id);
    reading.rows.delete(gone.id);
  }
  // A place's new name is in every thought written there.
  if (renamed) for (const row of [...reading.rows.values()]) put(row);
  reading.years = undefined;
}

async function load(caller: Caller): Promise<Reading> {
  const reading: Reading = {
    seq: 0,
    rows: new Map(),
    places: new Map(),
    index: new SearchIndex(),
    years: undefined,
  };
  let before: { before_written_at: string; before_id: string } | undefined;
  for (;;) {
    const { data, error } = await caller.supabase.rpc("fd_pull_initial", {
      before_written_at: before?.before_written_at ?? null,
      before_id: before?.before_id ?? null,
      lim: 2000,
    });
    if (error) throw failed("the journal", error.message);
    const page = data as Page;
    if (!before) reading.seq = page.seq ?? 0;
    take(reading, page);
    const last = page.thoughts?.at(-1);
    if (!page.more || !last) return reading;
    before = { before_written_at: last.written_at, before_id: last.id };
  }
}

async function catchUp(caller: Caller, reading: Reading): Promise<void> {
  for (;;) {
    const { data, error } = await caller.supabase.rpc("fd_pull", {
      since_seq: reading.seq,
      lim: 2000,
    });
    if (error) throw failed("what changed", error.message);
    const page = data as Page;
    if ((page.seq ?? reading.seq) !== reading.seq) take(reading, page);
    reading.seq = page.seq ?? reading.seq;
    if (!page.more) return;
  }
}

/** The journal, as it is now. */
function reading(caller: Caller): Promise<Reading> {
  const run = queue.then(async () => {
    kept ??= await load(caller);
    await catchUp(caller, kept);
    clearTimeout(letGo);
    letGo = setTimeout(forgetReading, LET_GO_AFTER_MS);
    letGo.unref();
    return kept;
  });
  queue = run.catch(() => null);
  return run;
}

const newestFirst = (a: ThoughtRow, b: ThoughtRow) =>
  a.written_at === b.written_at ? (a.id < b.id ? 1 : -1) : a.written_at < b.written_at ? 1 : -1;
const COLUMNS = THOUGHT_COLUMNS.split(",");
/** A row as every other route answers a thought: those fields, and no others. */
const shown = (row: ThoughtRow): ApiThought =>
  toThought(Object.fromEntries(COLUMNS.map((column) => [column, (row as never)[column]])));

export interface SearchAnswer {
  total: number;
  thoughts: ApiThought[];
  /** For each thought, the stretches of its text that answer the query. */
  marks: [start: number, end: number][][];
  per_year: [year: number, count: number][];
  when?: ReturnType<typeof whenOf>;
}
const whenOf = (when: When) => ({ ...when, months: [...when.months] });

export async function search(
  caller: Caller,
  asked: { q: string; order: Order; limit: number; when: boolean },
): Promise<SearchAnswer> {
  const { index, rows } = await reading(caller);
  const query = parseQuery(asked.q);
  const found = index.search(query, { order: asked.order, limit: asked.limit });
  const thoughts = found.ids.flatMap((id) => rows.get(id) ?? []);
  return {
    total: found.total,
    thoughts: thoughts.map(shown),
    marks: thoughts.map((row) => highlights(query, row.body)),
    per_year: [...found.perYear].sort(([a], [b]) => a - b),
    ...(asked.when ? { when: whenOf(index.when(query)) } : {}),
  };
}

export async function clock(caller: Caller, q: string): Promise<ReturnType<typeof whenOf>> {
  return whenOf((await reading(caller)).index.when(parseQuery(q)));
}

export async function contents(caller: Caller): Promise<Contents> {
  return (await reading(caller)).index.contents();
}

/** The thoughts of a date in each earlier year that has any, the most recent year first. */
export async function onThisDay(
  caller: Caller,
  date: string,
): Promise<{ year: number; thoughts: ApiThought[] }[]> {
  const { rows } = await reading(caller);
  const years = new Map<number, ThoughtRow[]>();
  for (const row of rows.values()) {
    if (row.local_date.slice(4) !== date.slice(4) || row.local_date >= date) continue;
    const year = Number(row.local_date.slice(0, 4));
    years.set(year, [...(years.get(year) ?? []), row]);
  }
  return [...years]
    .sort(([a], [b]) => b - a)
    .map(([year, found]) => ({ year, thoughts: found.sort(newestFirst).map(shown) }));
}

/** A thought at random, the older the likelier; the same seed draws the same one. */
export async function riffle(
  caller: Caller,
  seed: number,
  date: string,
): Promise<ApiThought | null> {
  const { rows } = await reading(caller);
  const counts = new Map<string, number>();
  for (const row of rows.values())
    counts.set(row.local_date, (counts.get(row.local_date) ?? 0) + 1);
  const drawn = drawDay(counts, seed, date);
  if (!drawn) return null;
  const day = [...rows.values()].filter((row) => row.local_date === drawn.day).sort(newestFirst);
  const row = day[drawn.index];
  return row ? shown(row) : null;
}

/** The chains of thoughts that answer earlier ones, each from its first on, the longest first. */
export async function threads(caller: Caller): Promise<ApiThought[][]> {
  const { rows } = await reading(caller);
  const answers = new Map<string, ThoughtRow[]>();
  const replying = new Set<string>();
  for (const row of rows.values()) {
    if (!row.reply_to) continue;
    replying.add(row.id);
    answers.set(row.reply_to, [...(answers.get(row.reply_to) ?? []), row]);
  }
  const oldestFirst = (a: ThoughtRow, b: ThoughtRow) => (a.written_at < b.written_at ? -1 : 1);
  return [...answers.keys()]
    .filter((id) => !replying.has(id))
    .flatMap((id) => rows.get(id) ?? [])
    .map((root) => {
      const chain = [root];
      const waiting = [root.id];
      while (waiting.length) {
        const next = (answers.get(waiting.shift() as string) ?? []).sort(oldestFirst);
        chain.push(...next);
        waiting.push(...next.map((row) => row.id));
      }
      return chain.sort(oldestFirst);
    })
    .sort((a, b) => b.length - a.length || (a[0]!.written_at < b[0]!.written_at ? 1 : -1))
    .map((chain) => chain.map(shown));
}

async function years(caller: Caller): Promise<Map<number, YearStats>> {
  const now = await reading(caller);
  if (now.years) return now.years;
  const byYear = new Map<number, ThoughtRow[]>();
  for (const row of now.rows.values()) {
    const year = Number(row.local_date.slice(0, 4));
    const list = byYear.get(year);
    if (list) list.push(row);
    else byYear.set(year, [row]);
  }
  now.years = new Map(
    [...byYear].map(([year, rows]) => [
      year,
      yearStats(
        year,
        rows.map((row) => statRow(row, now.places)),
      ),
    ]),
  );
  return now.years;
}

/** What the life adds up to (spec 12). */
export async function almanac(caller: Caller): Promise<LifeStats> {
  return lifeStats([...(await years(caller)).values()]);
}

/** One year's book: its figures, the words that were its own, and the places new in it. */
export async function almanacYear(
  caller: Caller,
  year: number,
): Promise<{
  year: YearStats;
  defining: ReturnType<typeof definingWords>;
  new_places: PlaceCount[];
}> {
  const all = [...(await years(caller)).values()];
  const stats = all.find((each) => each.year === year);
  if (!stats) throw new ApiError("not_found", "Nothing was written that year.");
  return {
    year: stats,
    defining: definingWords(
      stats,
      all.filter((each) => each !== stats),
    ),
    new_places: newPlaces(stats, all),
  };
}
