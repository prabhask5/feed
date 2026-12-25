// How a day is laid out (spec 23): which thought leads, which stories stand in the two columns
// and which are only a line each. The API lays a day out with this, by how many letters each has. The
// app, which can measure what it sets, fills its page with fill.ts, and has the lead from here.
import { wallTime } from "../time.ts";
import { readWeather, type WeatherKind } from "../weather.ts";

/** A thought as a paper needs it. */
export interface Entry {
  id: string;
  body: string;
  /** `YYYY-MM-DD`, where it was written. */
  day: string;
  /** Minutes after midnight, on the clock where it was written. */
  minutes: number;
  /** Epoch milliseconds: what orders the day. */
  writtenAt: number;
  place: string | null;
  weather: WeatherKind | null;
  /** The owner has made it the lead of its day. */
  leads: boolean;
  sketch: string | null;
}

export interface Layout {
  lead: Entry | null;
  /** The stories set in full, in the order they are read: one column, or two of about a height. */
  columns: Entry[][];
  /** The rest, a line each. */
  brief: Entry[];
}

/** How many stories have their words in full beside the lead. */
export const IN_FULL = 6;
/** What a story takes besides its letters, in letters: its byline and the rule over it. */
const OVERHEAD = 60;

/** What a stored thought has to say for itself: the server's row, the device's, or the API's. */
export interface StoredThought {
  id: string;
  body: string;
  written_at: string;
  tz: string;
  local_date: string;
  place_id: string | null;
  weather?: unknown;
  pinned: boolean;
  sketch_id: string | null;
}

/** `places`: the names of the owner's places, by id. */
export function entryOf(row: StoredThought, places: ReadonlyMap<string, string>): Entry {
  const writtenAt = Date.parse(row.written_at);
  return {
    id: row.id,
    body: row.body,
    day: row.local_date,
    minutes: wallTime(writtenAt, row.tz).minutes,
    writtenAt,
    place: (row.place_id && places.get(row.place_id)) || null,
    weather: readWeather(row.weather)?.kind ?? null,
    leads: row.pinned,
    sketch: row.sketch_id,
  };
}

/** Newest first; of two at one moment, the later id. */
export const newestFirst = (a: Entry, b: Entry): number =>
  b.writtenAt - a.writtenAt || (a.id < b.id ? 1 : -1);

export function layOut(entries: readonly Entry[]): Layout {
  const day = [...entries].sort(newestFirst);
  const lead = day.find((entry) => entry.leads) ?? day[0] ?? null;
  const rest = day.filter((entry) => entry !== lead);
  const full = rest.slice(0, IN_FULL);
  const columns: Entry[][] = full.length < 2 ? (full.length ? [full] : []) : [[], []];
  if (full.length > 1) {
    const heights = [0, 0];
    full.forEach((entry, i) => {
      // The first two stand side by side; each one after goes where there is more room.
      const side = i < 2 ? i : (heights[0] as number) <= (heights[1] as number) ? 0 : 1;
      (columns[side] as Entry[]).push(entry);
      heights[side] = (heights[side] as number) + OVERHEAD + entry.body.length;
    });
  }
  return { lead, columns, brief: rest.slice(IN_FULL) };
}
