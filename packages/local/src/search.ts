// The search index, kept on the device beside the thoughts (spec 11). It is made once, from
// every thought, and from then on it only learns what has changed: thoughts written here
// carry a number that grows (`changed`), and the index remembers the last one it has seen.
// It is written down in chunks, so that opening search reads the index and not the journal.
import { fold } from "@feed/shared/search/fold";
import {
  type Contents,
  type Found,
  type IndexChunk,
  type Order,
  SearchIndex,
  type When,
} from "@feed/shared/search/index";
import type { SearchDoc } from "@feed/shared/search/match";
import { parseQuery } from "@feed/shared/search/query";
import { afterDark } from "@feed/shared/sky";
import { localHour } from "@feed/shared/time";
import { readWeather } from "@feed/shared/weather";
import type { Store } from "./store.ts";
import type { ThoughtRow } from "./types.ts";

/** Goes up when what is written down can no longer be read by this code: the index is then made again. */
const FORMAT = 1;
const pad = (n: number, width: number) => String(n).padStart(width, "0");

interface Kept {
  format: number;
  /** The greatest `changed` the index has taken in. */
  cursor: number;
  /** The name each place had when its thoughts were taken in. */
  places: Record<string, string>;
}

/** A thought's row as search needs it. */
export function searchRow(row: ThoughtRow, places: ReadonlyMap<string, string>): SearchDoc {
  const writtenAt = Date.parse(row.written_at);
  return {
    id: row.id,
    body: row.body,
    place: (row.place_id && places.get(row.place_id)) || null,
    tags: row.tags.map(fold),
    localDate: row.local_date,
    hour: localHour(writtenAt, row.tz),
    writtenAt,
    sketch: row.sketch_id !== null,
    reply: row.reply_to !== null,
    pinned: row.pinned,
    weather: readWeather(row.weather)?.kind ?? null,
    night:
      row.lat !== null &&
      row.lng !== null &&
      afterDark(writtenAt, row.local_date, row.lat, row.lng),
  };
}

export class SearchKeeper {
  private index = new SearchIndex();
  private cursor = 0;
  private places = new Map<string, string>();
  private store: Store;
  /** What was done to be ready: read back what was kept, or made from every thought. */
  opened: "read" | "made" | undefined;

  constructor(store: Store) {
    this.store = store;
  }

  get size(): number {
    return this.index.size;
  }

  /** Reads the index back, or makes it; then takes in whatever has changed since it was written down. */
  async open(): Promise<void> {
    const [kept] = await this.store.kept<Kept>("meta");
    if (kept?.format === FORMAT) {
      const words = (await this.store.kept<string[]>("words:")).flat();
      this.index = SearchIndex.from(words, await this.store.kept<IndexChunk>("chunk:"));
      this.cursor = kept.cursor;
      this.places = new Map(Object.entries(kept.places));
      this.opened = "read";
    } else {
      await this.make();
      this.opened = "made";
    }
    await this.catchUp();
  }

  /** From nothing: every thought that is not in the trash, a page at a time. */
  private async make(): Promise<void> {
    this.index = new SearchIndex();
    this.places = new Map((await this.store.places()).map((place) => [place.id, place.name]));
    // Whatever is written while this runs has a greater number than this, and is taken in after.
    this.cursor = await this.store.lastChanged();
    let last: ThoughtRow | undefined;
    for (;;) {
      const rows = await this.store.livePage(last, 2000);
      for (const row of rows) this.index.add(searchRow(row, this.places));
      last = rows.at(-1);
      if (rows.length < 2000) break;
    }
    await this.write(true);
  }

  /** Takes in what has been written since the index last looked. Answers whether anything was. */
  async catchUp(): Promise<boolean> {
    let learned = false;
    // A place renamed: its thoughts are found under its new name.
    for (const place of await this.store.places()) {
      if (this.places.get(place.id) === place.name) continue;
      const known = this.places.has(place.id);
      this.places.set(place.id, place.name);
      if (!known) continue;
      for (const row of await this.store.atPlace(place.id)) {
        if (!row.deleted_at) this.index.add(searchRow(row, this.places));
      }
      learned = true;
    }
    for (;;) {
      const rows = await this.store.changedSince(this.cursor, 1000);
      for (const row of rows) {
        if (row.deleted_at) this.index.remove(row.id);
        else this.index.add(searchRow(row, this.places));
        this.cursor = Math.max(this.cursor, row.changed ?? 0);
      }
      learned ||= rows.length > 0;
      if (rows.length < 1000) break;
    }
    // A thought deleted for good leaves no row to say so, and the pages of a first sync
    // arrive without a number: if the counts differ, ask which thoughts there are.
    if (this.index.size !== (await this.store.liveCount())) {
      const live = new Set(await this.store.liveIds());
      for (const id of this.index.ids()) if (!live.has(id)) this.index.remove(id);
      const lacking = [...live].filter((id) => !this.index.has(id));
      for (let from = 0; from < lacking.length; from += 500) {
        for (const row of await this.store.many(lacking.slice(from, from + 500))) {
          if (!row.deleted_at) this.index.add(searchRow(row, this.places));
        }
      }
      learned = true;
    }
    if (learned) await this.write(false);
    return learned;
  }

  /** Writes down what has changed in the index: its new words, its changed chunks, how far it has read. */
  private async write(afresh: boolean): Promise<void> {
    // Too much of it struck out: it is smaller made again, and then written whole.
    if (!afresh && this.index.waste > 0.5 && this.index.size > 1000) return this.make();
    const { from, words, chunks } = this.index.chunks();
    const entries = new Map<string, unknown>();
    if (words.length > 0) entries.set(`words:${pad(from, 9)}`, words);
    for (const [n, chunk] of chunks) entries.set(`chunk:${pad(n, 6)}`, chunk);
    const kept: Kept = {
      format: FORMAT,
      cursor: this.cursor,
      places: Object.fromEntries(this.places),
    };
    entries.set("meta", kept);
    await this.store.keep(entries, afresh ? ["words:", "chunk:", "meta"] : []);
  }

  /** When the thoughts that answer a query were written (for the clock and the word lens). */
  when(text: string): When {
    return this.index.when(parseQuery(text));
  }

  /** The back-of-the-book index: every tag and place, with its days. */
  contents(): Contents {
    return this.index.contents();
  }

  search(text: string, options: { order?: Order; limit?: number } = {}): Found {
    return this.index.search(parseQuery(text), options);
  }
}
