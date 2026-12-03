// The almanac, kept on the device beside the thoughts (spec 12). Each year's figures are
// worked out from that year's thoughts and written down; from then on only a year whose
// thoughts have changed is worked out again, and the life is added up from its years.
import {
  lifeStats,
  type LifeStats,
  type StatThought,
  yearStats,
  type YearStats,
} from "@feed/shared/almanac";
import { wallTime } from "@feed/shared/time";
import type { Store } from "./store.ts";
import type { ThoughtRow } from "./types.ts";

/** Goes up when what is written down can no longer be read by this code: every year is then worked out again. */
const FORMAT = 2;

interface Kept {
  format: number;
  /** The greatest `changed` the almanac has taken in. */
  cursor: number;
  /** The name each place had when its years were worked out. */
  places: Record<string, string>;
}

/** A thought's row as the almanac needs it. */
export function statRow(row: ThoughtRow, places: ReadonlyMap<string, string>): StatThought {
  const writtenAt = Date.parse(row.written_at);
  return {
    id: row.id,
    body: row.body,
    localDate: row.local_date,
    minutes: wallTime(writtenAt, row.tz).minutes,
    writtenAt,
    sketchId: row.sketch_id,
    place: (row.place_id && places.get(row.place_id)) || null,
    lat: row.lat,
    lng: row.lng,
  };
}

export class AlmanacKeeper {
  private years = new Map<number, YearStats>();
  private cursor = 0;
  private places = new Map<string, string>();
  private store: Store;
  /** The years worked out since this was opened, in order: what a test asks about. */
  worked: number[] = [];

  constructor(store: Store) {
    this.store = store;
  }

  /** Reads what was written down, then works out whatever has changed since. */
  async open(): Promise<void> {
    const [kept] = await this.store.kept<Kept>("almanac-meta");
    if (kept?.format === FORMAT) {
      for (const year of await this.store.kept<YearStats>("almanac:"))
        this.years.set(year.year, year);
      this.cursor = kept.cursor;
      this.places = new Map(Object.entries(kept.places));
    }
    await this.catchUp();
  }

  /** Works out again each year whose thoughts are not what they were. Answers which years those were. */
  async catchUp(): Promise<number[]> {
    const stale = new Set<number>();
    // A place renamed: the years that have it are written under its new name.
    const names = new Map((await this.store.places()).map((place) => [place.id, place.name]));
    for (const [id, name] of names) {
      const was = this.places.get(id);
      if (was !== undefined && was !== name) {
        for (const year of this.years.values())
          if (year.places.some((place) => place.name === was)) stale.add(year.year);
      }
    }
    this.places = names;
    // Thoughts written since: the years they are in now.
    let cursor = this.cursor;
    for (;;) {
      const rows = await this.store.changedSince(cursor, 1000);
      for (const row of rows) {
        stale.add(Number(row.local_date.slice(0, 4)));
        cursor = Math.max(cursor, row.changed ?? 0);
      }
      if (rows.length < 1000) break;
    }
    // And the years that do not hold what the device holds: a thought moved out of one, or
    // deleted for good, or arrived in a first sync, says nothing of the year it left or joined.
    const counts = new Map<number, number>();
    for (const [date, count] of await this.store.dayCounts()) {
      const year = Number(date.slice(0, 4));
      counts.set(year, (counts.get(year) ?? 0) + count);
    }
    for (const year of new Set([...counts.keys(), ...this.years.keys()])) {
      if ((this.years.get(year)?.thoughts ?? 0) !== (counts.get(year) ?? 0)) stale.add(year);
    }
    const entries = new Map<string, unknown>();
    for (const year of [...stale].sort()) {
      const rows = await this.store.between(`${year}-01-01`, `${year}-12-31`);
      const stats = yearStats(
        year,
        rows.map((row) => statRow(row, this.places)),
      );
      this.years.set(year, stats);
      this.worked.push(year);
      entries.set(`almanac:${year}`, stats);
    }
    if (stale.size > 0 || cursor !== this.cursor) {
      this.cursor = cursor;
      const kept: Kept = { format: FORMAT, cursor, places: Object.fromEntries(this.places) };
      entries.set("almanac-meta", kept);
      await this.store.keep(entries);
    }
    return [...stale].sort();
  }

  /** Every year that has thoughts, in order. */
  all(): YearStats[] {
    return [...this.years.values()]
      .filter((year) => year.thoughts > 0)
      .sort((a, b) => a.year - b.year);
  }
  year(year: number): YearStats | undefined {
    return this.years.get(year);
  }
  life(): LifeStats {
    return lifeStats(this.all());
  }
}
