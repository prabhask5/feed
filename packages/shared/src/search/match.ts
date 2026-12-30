// Whether a thought answers a query, worked out the plain way: one thought, one query, every
// rule spelled out (spec 11). The index answers the same question quickly; a property test
// holds it to this.
import { tokens, tokenSpans } from "./fold.ts";
import type { Query, Term } from "./query.ts";

/** A thought as search needs it. */
export interface SearchDoc {
  id: string;
  body: string;
  /** The name of its place, as on its stamp. */
  place: string | null;
  tags: string[];
  /** `YYYY-MM-DD`, in the time zone it was written in. */
  localDate: string;
  /** 0 to 23, on the clock where it was written. */
  hour: number;
  writtenAt: number;
  sketch: boolean;
  reply: boolean;
  pinned: boolean;
  weather: string | null;
  /** Written after dark, where that is known. */
  night: boolean;
}

/** Whether two words are the same but for one letter added, dropped or changed. */
export function oneAway(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  // The rest must agree after the one letter that differs.
  return short.length === long.length
    ? short.slice(i + 1) === long.slice(i + 1)
    : short.slice(i) === long.slice(i + 1);
}

/** A typed word of five letters or more also finds a word one letter away from it. */
export const TYPO_FROM = 5;

/**
 * Whether a word of a thought answers a typed word. `loose`: a word one letter away also
 * answers. That is for finding; what is excluded is excluded by its beginning only, so that
 * `-train` does not take away every thought of rain.
 */
export const wordMatches = (token: string, word: string, loose = true) =>
  token.startsWith(word) || (loose && word.length >= TYPO_FROM && oneAway(token, word));

/** Where `words` stand side by side in `list`; with `open`, the last only has to begin a word. */
function runs(list: string[], words: string[], open: boolean): number[] {
  const found: number[] = [];
  for (let at = 0; at + words.length <= list.length; at++) {
    const same = words.every((word, i) =>
      open && i === words.length - 1
        ? (list[at + i] as string).startsWith(word)
        : list[at + i] === word,
    );
    if (same) found.push(at);
  }
  return found;
}

/** A thought's words, worked out once for as long as the thought is in hand. */
const worded = new WeakMap<SearchDoc, { body: string[]; place: string[] }>();
function wordsOf(doc: SearchDoc): { body: string[]; place: string[] } {
  let words = worded.get(doc);
  if (!words) worded.set(doc, (words = { body: tokens(doc.body), place: tokens(doc.place ?? "") }));
  return words;
}

function holds(term: Term, doc: SearchDoc, loose: boolean): boolean {
  switch (term.kind) {
    case "word":
      // Anywhere a word can be: what was written, and where.
      return [...wordsOf(doc).body, ...wordsOf(doc).place].some((t) =>
        wordMatches(t, term.word, loose),
      );
    case "phrase":
      return runs(wordsOf(doc).body, term.words, false).length > 0;
    case "tag":
      return doc.tags.includes(term.tag);
    case "year":
      return Number(doc.localDate.slice(0, 4)) === term.year;
    case "month":
      return Number(doc.localDate.slice(5, 7)) === term.month;
    case "within":
      return doc.localDate >= term.first && doc.localDate <= term.last;
    case "before":
      return doc.localDate < term.date;
    case "after":
      return doc.localDate > term.date;
    case "at":
      return runs(wordsOf(doc).place, term.words, true).length > 0;
    case "hour":
      return term.from <= term.to
        ? doc.hour >= term.from && doc.hour <= term.to
        : doc.hour >= term.from || doc.hour <= term.to;
    case "has":
      return term.what === "sketch" ? doc.sketch : doc.place !== null;
    case "is":
      return term.what === "reply" ? doc.reply : term.what === "pinned" ? doc.pinned : doc.night;
    case "weather":
      return doc.weather === term.weather;
  }
}

export const matches = (query: Query, doc: SearchDoc): boolean =>
  query.clauses.every((clause) => holds(clause.term, doc, !clause.not) !== clause.not);

/**
 * Where in a thought's words the query is answered: the stretches to draw the marker over,
 * in order and not overlapping. Only what was asked for is marked, never what was excluded.
 */
export function highlights(query: Query, body: string): [start: number, end: number][] {
  const spans = tokenSpans(body);
  const list = spans.map((span) => span.token);
  const marked: [number, number][] = [];
  const mark = (from: number, to: number) =>
    marked.push([(spans[from] as { start: number }).start, (spans[to] as { end: number }).end]);
  for (const { term, not } of query.clauses) {
    if (not) continue;
    if (term.kind === "word") {
      list.forEach((token, i) => wordMatches(token, term.word) && mark(i, i));
    } else if (term.kind === "phrase") {
      for (const at of runs(list, term.words, false)) mark(at, at + term.words.length - 1);
    } else if (term.kind === "tag") {
      // The tag as written, with its `#`.
      list.forEach((token, i) => {
        const start = (spans[i] as { start: number }).start;
        if (token === term.tag && body[start - 1] === "#")
          marked.push([start - 1, (spans[i] as { end: number }).end]);
      });
    }
  }
  marked.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const span of marked) {
    const last = merged.at(-1);
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([...span]);
  }
  return merged;
}
