// The search index (spec 11): every thought's words, kept so that a query over a lifetime is
// answered between two keystrokes. It answers exactly what `matches` answers, one thought at
// a time; a property test holds the two together.
//
// Thoughts are numbered in the order they are added. A thought that changes is added again
// under a new number and its old entry is struck out, so nothing already written down ever
// has to move. What is kept for each entry: its words as numbers (a word's number is its
// place in the vocabulary), its tags, its place's name, and the few facts the filters ask
// about. For each word, the entries it is in.
import { tokens } from "./fold.ts";
import { oneAway, type SearchDoc, TYPO_FROM } from "./match.ts";
import type { Clause, Query } from "./query.ts";

/** A list of numbers that grows. */
class Numbers {
  items: Uint32Array;
  length = 0;
  constructor(room = 8) {
    this.items = new Uint32Array(room);
  }
  push(value: number): void {
    if (this.length === this.items.length) {
      const grown = new Uint32Array(this.items.length * 2);
      grown.set(this.items);
      this.items = grown;
    }
    this.items[this.length++] = value;
  }
}

const FLAG = { sketch: 1, reply: 2, pinned: 4, night: 8 } as const;
const WEATHERS = ["", "clear", "cloud", "rain", "snow", "storm", "fog", "wind"];
/** How many entries are written down together (see `chunks`). */
export const CHUNK = 2000;

export type Order = "newest" | "oldest" | "best";
export interface Found {
  /** How many thoughts answer the query. */
  total: number;
  /** The first of them, in the order asked for. */
  ids: string[];
  /** How many in each year, for the histogram. */
  perYear: Map<number, number>;
}

/** When the thoughts that answer a query were written. */
export interface When {
  total: number;
  /** For each hour on the clock, 0 to 23. */
  hours: number[];
  /** For each day of the week, Monday first. */
  weekdays: number[];
  /** For each month that has any, `YYYY-MM`. */
  months: Map<string, number>;
  /** The first and the last of them. */
  first: string | null;
  last: string | null;
}
export interface ContentsLine {
  name: string;
  /** How many thoughts. */
  count: number;
  /** The days referred to, `YYYY-MM-DD`: the first few and the last. */
  days: string[];
  /** How many days between the first few and the last are left out. */
  more: number;
}
export interface Contents {
  tags: ContentsLine[];
  places: ContentsLine[];
}
const isoDay = (date: number) => {
  const text = String(date);
  return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}`;
};

/** One chunk of entries, as it is written down: plain arrays, in entry order. */
export interface IndexChunk {
  ids: string[];
  alive: boolean[];
  /** Each entry's words, as vocabulary numbers. */
  words: number[][];
  tags: number[][];
  place: (string | null)[];
  date: number[];
  hour: number[];
  flags: number[];
  weather: number[];
  writtenAt: number[];
}

interface Entry {
  id: string;
  words: Uint32Array;
  tags: Uint32Array;
  /** Its place among the distinct place names, or -1. */
  place: number;
  /** YYYYMMDD as a number. */
  date: number;
  hour: number;
  flags: number;
  weather: number;
  writtenAt: number;
  alive: boolean;
}

/** Whether one thought comes after another: thoughts of the same moment by id, as the feed has them. */
const later = (a: Entry, b: Entry) =>
  a.writtenAt === b.writtenAt ? a.id > b.id : a.writtenAt > b.writtenAt;

export class SearchIndex {
  private vocabulary: string[] = [];
  private numbers = new Map<string, number>();
  private entries: Entry[] = [];
  private byId = new Map<string, number>();
  /** For each word, the entries whose text has it. */
  private postings: Numbers[] = [];
  private tagged: Numbers[] = [];
  private places: string[] = [];
  private placeWords: string[][] = [];
  private placeNumbers = new Map<string, number>();
  /** Entries, newest thought first. Made again when it is next needed after a change. */
  private newest: Uint32Array | undefined;
  /** Chunks, and how much of the vocabulary, not yet written down. */
  private dirty = new Set<number>();
  private written = 0;
  private live = 0;

  /** How many thoughts are in the index. */
  get size(): number {
    return this.live;
  }
  has(id: string): boolean {
    return this.byId.has(id);
  }
  /** The thoughts in the index. */
  ids(): string[] {
    return [...this.byId.keys()];
  }

  private number(word: string): number {
    let n = this.numbers.get(word);
    if (n === undefined) {
      n = this.vocabulary.length;
      this.vocabulary.push(word);
      this.numbers.set(word, n);
      this.postings.push(new Numbers(2));
      this.tagged.push(new Numbers(1));
    }
    return n;
  }
  private placeNumber(name: string | null): number {
    if (name === null) return -1;
    let n = this.placeNumbers.get(name);
    if (n === undefined) {
      n = this.places.length;
      this.places.push(name);
      this.placeWords.push(tokens(name));
      this.placeNumbers.set(name, n);
    }
    return n;
  }

  /** Puts an entry at the end, and into the lists of its words. */
  private append(entry: Entry): void {
    const at = this.entries.length;
    this.entries.push(entry);
    if (!entry.alive) return;
    this.byId.set(entry.id, at);
    this.live++;
    let last = -1;
    // Each word once: an entry is in a word's list once however often it says the word.
    for (const word of Uint32Array.from(entry.words).sort()) {
      if (word !== last) (this.postings[word] as Numbers).push(at);
      last = word;
    }
    for (const tag of entry.tags) (this.tagged[tag] as Numbers).push(at);
    this.newest = undefined;
  }

  /** Adds a thought, or, if it is there already, replaces what the index knew of it. */
  add(doc: SearchDoc): void {
    this.remove(doc.id);
    this.append({
      id: doc.id,
      words: Uint32Array.from(tokens(doc.body), (word) => this.number(word)),
      tags: Uint32Array.from(doc.tags, (tag) => this.number(tag)),
      place: this.placeNumber(doc.place),
      date: Number(doc.localDate.replaceAll("-", "")),
      hour: doc.hour,
      flags:
        (doc.sketch ? FLAG.sketch : 0) |
        (doc.reply ? FLAG.reply : 0) |
        (doc.pinned ? FLAG.pinned : 0) |
        (doc.night ? FLAG.night : 0),
      weather: Math.max(0, WEATHERS.indexOf(doc.weather ?? "")),
      writtenAt: doc.writtenAt,
      alive: true,
    });
    this.dirty.add(Math.floor((this.entries.length - 1) / CHUNK));
  }

  /** Strikes a thought out. Its entry stays where it is, and answers nothing. */
  remove(id: string): void {
    const at = this.byId.get(id);
    if (at === undefined) return;
    (this.entries[at] as Entry).alive = false;
    this.byId.delete(id);
    this.live--;
    this.dirty.add(Math.floor(at / CHUNK));
    this.newest = undefined;
  }

  /** How much of the index is entries that have been struck out: past a point, it is worth making again. */
  get waste(): number {
    return this.entries.length === 0 ? 0 : 1 - this.live / this.entries.length;
  }

  // ── asking ───────────────────────────────────────────────────────────────
  /** The entries a word answers for: 1 where a word of the thought, or of its place, does. */
  private wordMask(word: string, loose: boolean, score?: Float32Array): Uint8Array {
    const mask = new Uint8Array(this.entries.length);
    for (let n = 0; n < this.vocabulary.length; n++) {
      const known = this.vocabulary[n] as string;
      const points = known === word ? 3 : known.startsWith(word) ? 2 : 0;
      if (
        !points &&
        !(
          loose &&
          word.length >= TYPO_FROM &&
          Math.abs(known.length - word.length) <= 1 &&
          oneAway(known, word)
        )
      )
        continue;
      const list = this.postings[n] as Numbers;
      for (let i = 0; i < list.length; i++) {
        const at = list.items[i] as number;
        mask[at] = 1;
        if (score) score[at] = (score[at] as number) + (points || 1);
      }
    }
    const there = this.placeWords.map((words) =>
      words.some(
        (known) =>
          known.startsWith(word) || (loose && word.length >= TYPO_FROM && oneAway(known, word)),
      ),
    );
    if (there.some(Boolean)) {
      this.entries.forEach((entry, at) => {
        if (entry.place >= 0 && there[entry.place]) mask[at] = 1;
      });
    }
    return mask;
  }

  private phraseMask(words: string[], score?: Float32Array): Uint8Array {
    const mask = new Uint8Array(this.entries.length);
    const wanted = words.map((word) => this.numbers.get(word));
    if (wanted.includes(undefined)) return mask;
    const phrase = wanted as number[];
    // Looked for among the entries of its rarest word.
    const rarest = phrase.reduce((a, b) =>
      (this.postings[a] as Numbers).length <= (this.postings[b] as Numbers).length ? a : b,
    );
    const list = this.postings[rarest] as Numbers;
    for (let i = 0; i < list.length; i++) {
      const at = list.items[i] as number;
      const text = (this.entries[at] as Entry).words;
      for (let from = 0; from + phrase.length <= text.length; from++) {
        let same = true;
        for (let k = 0; same && k < phrase.length; k++) same = text[from + k] === phrase[k];
        if (same) {
          mask[at] = 1;
          if (score) score[at] = (score[at] as number) + 4;
          break;
        }
      }
    }
    return mask;
  }

  /** For one clause: whether an entry answers it. */
  private test(clause: Clause, score?: Float32Array): (entry: Entry, at: number) => boolean {
    const term = clause.term;
    const points = clause.not ? undefined : score;
    switch (term.kind) {
      case "word": {
        const mask = this.wordMask(term.word, !clause.not, points);
        return (_entry, at) => mask[at] === 1;
      }
      case "phrase": {
        const mask = this.phraseMask(term.words, points);
        return (_entry, at) => mask[at] === 1;
      }
      case "tag": {
        const n = this.numbers.get(term.tag);
        return (entry) => n !== undefined && entry.tags.includes(n);
      }
      case "at": {
        const there = this.placeWords.map((words) => {
          for (let from = 0; from + term.words.length <= words.length; from++) {
            if (
              term.words.every((word, i) =>
                i === term.words.length - 1
                  ? (words[from + i] as string).startsWith(word)
                  : words[from + i] === word,
              )
            )
              return true;
          }
          return false;
        });
        return (entry) => entry.place >= 0 && there[entry.place] === true;
      }
      case "year":
        return (entry) => Math.floor(entry.date / 10000) === term.year;
      case "month":
        return (entry) => Math.floor(entry.date / 100) % 100 === term.month;
      case "before": {
        const day = Number(term.date.replaceAll("-", ""));
        return (entry) => entry.date < day;
      }
      case "after": {
        const day = Number(term.date.replaceAll("-", ""));
        return (entry) => entry.date > day;
      }
      case "hour":
        return term.from <= term.to
          ? (entry) => entry.hour >= term.from && entry.hour <= term.to
          : (entry) => entry.hour >= term.from || entry.hour <= term.to;
      case "has":
        return term.what === "sketch"
          ? (entry) => (entry.flags & FLAG.sketch) !== 0
          : (entry) => entry.place >= 0;
      case "is": {
        const flag = FLAG[term.what];
        return (entry) => (entry.flags & flag) !== 0;
      }
      case "weather": {
        const n = WEATHERS.indexOf(term.weather);
        return (entry) => entry.weather === n;
      }
    }
  }

  /** The thoughts that answer a query: how many, when, and the first `limit` of them. */
  search(query: Query, options: { order?: Order; limit?: number } = {}): Found {
    const { order = "newest", limit = 50 } = options;
    const score = order === "best" ? new Float32Array(this.entries.length) : undefined;
    const tests = query.clauses.map((clause) => ({
      not: clause.not,
      holds: this.test(clause, score),
    }));
    this.newest ??= Uint32Array.from(this.entries.keys())
      .filter((at) => (this.entries[at] as Entry).alive)
      .sort((a, b) => {
        return later(this.entries[a] as Entry, this.entries[b] as Entry) ? -1 : 1;
      });
    const found: number[] = [];
    const perYear = new Map<number, number>();
    let total = 0;
    const walk = order === "oldest" ? this.newest.length - 1 : 0;
    const step = order === "oldest" ? -1 : 1;
    for (let i = walk; i >= 0 && i < this.newest.length; i += step) {
      const at = this.newest[i] as number;
      const entry = this.entries[at] as Entry;
      let answers = true;
      for (let k = 0; answers && k < tests.length; k++) {
        const { not, holds } = tests[k] as (typeof tests)[number];
        answers = holds(entry, at) !== not;
      }
      if (!answers) continue;
      total++;
      const year = Math.floor(entry.date / 10000);
      perYear.set(year, (perYear.get(year) ?? 0) + 1);
      if (score || found.length < limit) found.push(at);
    }
    if (score) {
      // The best answers first: the most of what was asked for, said the most exactly; then the newest.
      const place = new Map(Array.from(this.newest, (at, i) => [at, i]));
      found.sort(
        (a, b) =>
          (score[b] as number) - (score[a] as number) ||
          (place.get(a) as number) - (place.get(b) as number),
      );
      found.length = Math.min(found.length, limit);
    }
    return { total, ids: found.map((at) => (this.entries[at] as Entry).id), perYear };
  }

  // ── counting, for the doorways (spec 11) ─────────────────────────────────
  /** The entries that answer a query, as they are. */
  private *answering(query: Query): Generator<Entry> {
    const tests = query.clauses.map((clause) => ({ not: clause.not, holds: this.test(clause) }));
    for (let at = 0; at < this.entries.length; at++) {
      const entry = this.entries[at] as Entry;
      if (entry.alive && tests.every(({ not, holds }) => holds(entry, at) !== not)) yield entry;
    }
  }

  /**
   * The thoughts that answer a query, counted by when they were written: for each hour of
   * the day, each day of the week (Monday first) and each month of each year (`YYYY-MM`),
   * with the first and the last of them.
   */
  when(query: Query): When {
    const when: When = {
      total: 0,
      hours: Array(24).fill(0),
      weekdays: Array(7).fill(0),
      months: new Map(),
      first: null,
      last: null,
    };
    let [first, last] = [undefined as Entry | undefined, undefined as Entry | undefined];
    for (const entry of this.answering(query)) {
      when.total++;
      (when.hours[entry.hour] as number)++;
      const [year, month, day] = [
        Math.floor(entry.date / 10000),
        Math.floor(entry.date / 100) % 100,
        entry.date % 100,
      ];
      // Monday is 0: a week on paper begins with it.
      (when.weekdays[(new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7] as number)++;
      const key = `${year}-${String(month).padStart(2, "0")}`;
      when.months.set(key, (when.months.get(key) ?? 0) + 1);
      if (!first || later(first, entry)) first = entry;
      if (!last || later(entry, last)) last = entry;
    }
    // In the order of the calendar, whatever was added or changed when.
    when.months = new Map([...when.months].sort(([a], [b]) => (a < b ? -1 : 1)));
    when.first = first?.id ?? null;
    when.last = last?.id ?? null;
    return when;
  }

  /**
   * The back-of-the-book index: every tag and every place, in the order of the alphabet,
   * each with how many thoughts and the days of the first few and the last.
   */
  contents(pages = 8): Contents {
    const gather = (key: (entry: Entry) => readonly number[]) => {
      const days = new Map<number, number[]>();
      for (const entry of this.entries) {
        if (!entry.alive) continue;
        for (const n of key(entry)) {
          const list = days.get(n);
          if (list) list.push(entry.date);
          else days.set(n, [entry.date]);
        }
      }
      return days;
    };
    const lines = (days: Map<number, number[]>, name: (n: number) => string): ContentsLine[] =>
      [...days]
        .map(([n, dates]) => {
          const sorted = [...new Set(dates)].sort((a, b) => a - b);
          // The first days and the last: a long entry in an index trails off, and then says where it ends.
          const shown =
            sorted.length > pages
              ? [...sorted.slice(0, pages - 1), sorted.at(-1) as number]
              : sorted;
          return {
            name: name(n),
            count: dates.length,
            days: shown.map(isoDay),
            more: sorted.length - shown.length,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, "en"));
    return {
      tags: lines(
        gather((entry) => [...new Set(entry.tags)]),
        (n) => this.vocabulary[n] as string,
      ),
      places: lines(
        gather((entry) => (entry.place < 0 ? [] : [entry.place])),
        (n) => this.places[n] as string,
      ),
    };
  }

  // ── writing down, and reading back ───────────────────────────────────────
  /**
   * What has changed since this was last asked: the words new to the vocabulary, with where
   * they begin in it, and each chunk of entries that is not as it was written down.
   */
  chunks(): { from: number; words: string[]; chunks: Map<number, IndexChunk> } {
    const chunks = new Map<number, IndexChunk>();
    for (const n of this.dirty) {
      const part = this.entries.slice(n * CHUNK, (n + 1) * CHUNK);
      chunks.set(n, {
        ids: part.map((e) => e.id),
        alive: part.map((e) => e.alive),
        words: part.map((e) => Array.from(e.words)),
        tags: part.map((e) => Array.from(e.tags)),
        place: part.map((e) => (e.place < 0 ? null : (this.places[e.place] as string))),
        date: part.map((e) => e.date),
        hour: part.map((e) => e.hour),
        flags: part.map((e) => e.flags),
        weather: part.map((e) => e.weather),
        writtenAt: part.map((e) => e.writtenAt),
      });
    }
    const from = this.written;
    this.dirty.clear();
    this.written = this.vocabulary.length;
    return { from, words: this.vocabulary.slice(from), chunks };
  }

  /** An index from what was written down: the vocabulary whole, and the chunks in order. No text is read again. */
  static from(words: string[], chunks: IndexChunk[]): SearchIndex {
    const index = new SearchIndex();
    for (const word of words) index.number(word);
    for (const chunk of chunks) {
      chunk.ids.forEach((id, i) =>
        index.append({
          id,
          alive: chunk.alive[i] as boolean,
          words: Uint32Array.from(chunk.words[i] as number[]),
          tags: Uint32Array.from(chunk.tags[i] as number[]),
          place: index.placeNumber(chunk.place[i] as string | null),
          date: chunk.date[i] as number,
          hour: chunk.hour[i] as number,
          flags: chunk.flags[i] as number,
          weather: chunk.weather[i] as number,
          writtenAt: chunk.writtenAt[i] as number,
        }),
      );
    }
    index.written = index.vocabulary.length;
    return index;
  }
}
