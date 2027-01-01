// The journal as the server reads it for the API (spec 22): the same search index, the same laying
// out of a day and the same counting of a year that the app does on the device, over a copy kept
// in this process and brought up to date by seq before each answer. It is read as the caller, so
// row level security applies, and it is let go when nobody has asked for a while. The app never
// uses this: its own copy is on the device.
import type { ThoughtRow } from "@feed/local";
import { searchRow } from "@feed/local/search";
import {
  type ApiBackPage,
  type ApiPaper,
  type ApiThought,
  THOUGHT_COLUMNS,
} from "@feed/shared/api";
import { backPage as countYear } from "@feed/shared/edition/back-page";
import { headlineSize, splitThought } from "@feed/shared/edition/headline";
import { type Entry, entryOf, layOut } from "@feed/shared/edition/paper";
import { sceneOf } from "@feed/shared/edition/scene";
import { type Order, SearchIndex } from "@feed/shared/search/index";
import { highlights } from "@feed/shared/search/match";
import { parseQuery } from "@feed/shared/search/query";
import type { Caller } from "./auth";
import { ApiError } from "./http";
import { pageOf } from "./rows";
import { toThought } from "./thoughts";

interface Reading {
  seq: number;
  rows: Map<string, ThoughtRow>;
  places: Map<string, string>;
  index: SearchIndex;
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

function forgetReading(): void {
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
}

async function load(caller: Caller): Promise<Reading> {
  const reading: Reading = {
    seq: 0,
    rows: new Map(),
    places: new Map(),
    index: new SearchIndex(),
  };
  let before: { before_written_at: string; before_id: string } | undefined;
  for (;;) {
    const { data, error } = await caller.supabase.rpc("fd_pull_initial", {
      before_written_at: before?.before_written_at ?? null,
      before_id: before?.before_id ?? null,
      lim: 2000,
    });
    if (error) throw failed("the journal", error.message);
    const page = pageOf<Page>(data);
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
    const page = pageOf<Page>(data);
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
}

export async function search(
  caller: Caller,
  asked: { q: string; order: Order; limit: number },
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
  };
}

/** A day's paper (spec 23). */
export async function paper(caller: Caller, day: string): Promise<ApiPaper> {
  const { rows, places } = await reading(caller);
  const entries: Entry[] = [];
  const counts = new Map<string, number>();
  for (const row of rows.values()) {
    if (row.local_date === day) entries.push(entryOf(row, places));
    else counts.set(row.local_date, (counts.get(row.local_date) ?? 0) + 1);
  }
  let [before, after]: (string | undefined)[] = [];
  for (const each of counts.keys()) {
    if (each < day && (!before || each > before)) before = each;
    if (each > day && (!after || each < after)) after = each;
  }
  const { lead, columns, brief } = layOut(entries);
  const story = (entry: Entry) => {
    const { headline, story } = splitThought(entry.body);
    return {
      thought: shown(rows.get(entry.id) as ThoughtRow),
      place: entry.place,
      minutes: entry.minutes,
      headline: headline ? { text: headline, size: headlineSize(headline.length) } : null,
      story,
    };
  };
  return {
    day,
    thoughts: entries.length,
    lead: lead && story(lead),
    columns: columns.map((column) => column.map(story)),
    brief: brief.map(story),
    picture: lead && sceneOf(lead),
    before: before ? { day: before, thoughts: counts.get(before) as number } : null,
    after: after ?? null,
  };
}

/** A year's back page (spec 23), with the clues of a date. */
export async function backPage(caller: Caller, year: number, today: string): Promise<ApiBackPage> {
  const { rows, places } = await reading(caller);
  const entries: Entry[] = [];
  let before: number | null = null;
  for (const row of rows.values()) {
    const its = Number(row.local_date.slice(0, 4));
    if (its === year) entries.push(entryOf(row, places));
    else if (its < year && its > (before ?? 0)) before = its;
  }
  const { thoughts, written, squares, clues } = countYear(year, entries, today);
  return {
    year,
    thoughts,
    written,
    squares: squares.map((square) => (square === "written" ? "#" : ".")).join(""),
    clues,
    before,
  };
}
