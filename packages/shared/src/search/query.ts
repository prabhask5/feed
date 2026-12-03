// The query language of search (spec 11): words, "exact phrases", #tags, -exclusions and a
// handful of filters, all of which must hold. Whatever is typed is a query: something that
// is not a filter is read as words.
import { tokens } from "./fold.ts";

export type Term =
  /** A word: found at the beginning of a word of the thought, or, from five letters, one letter away from one. */
  | { kind: "word"; word: string }
  /** Words side by side, exactly. */
  | { kind: "phrase"; words: string[] }
  | { kind: "tag"; tag: string }
  | { kind: "year"; year: number }
  /** 1 to 12, of any year. */
  | { kind: "month"; month: number }
  /** On a day before this one (`YYYY-MM-DD`). */
  | { kind: "before"; date: string }
  /** On a day after this one. */
  | { kind: "after"; date: string }
  /** Written at a place whose name has these words side by side, the last by its beginning. */
  | { kind: "at"; words: string[] }
  /** The hour on the clock where it was written: one hour, or from one to another, round midnight if need be. */
  | { kind: "hour"; from: number; to: number }
  | { kind: "has"; what: "sketch" | "place" }
  | { kind: "is"; what: "reply" | "pinned" | "night" }
  | { kind: "weather"; weather: string };

export interface Clause {
  term: Term;
  /** The thought must not match. */
  not: boolean;
}
export interface Query {
  clauses: Clause[];
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const WEATHERS = ["clear", "cloud", "rain", "snow", "storm", "fog", "wind"];
const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** A year, a month or a day, as its first and last days. */
function period(text: string): [first: string, last: string] | undefined {
  const found = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(text);
  if (!found) return undefined;
  const [year, month, day] = [
    Number(found[1]),
    found[2] && Number(found[2]),
    found[3] && Number(found[3]),
  ];
  if (month !== undefined && month !== "" && (month < 1 || month > 12)) return undefined;
  if (!month) return [`${found[1]}-01-01`, `${found[1]}-12-31`];
  if (!day)
    return [
      `${found[1]}-${pad(month)}-01`,
      `${found[1]}-${pad(month)}-${pad(daysIn(year, month))}`,
    ];
  if (day < 1 || day > daysIn(year, month)) return undefined;
  return [`${found[1]}-${pad(month)}-${pad(day)}`, `${found[1]}-${pad(month)}-${pad(day)}`];
}

/** A filter, when `name:value` is one. */
function filter(name: string, value: string): Term | undefined {
  const words = tokens(value);
  const word = words.join(" ");
  switch (name) {
    case "in": {
      if (/^\d{4}$/.test(value)) return { kind: "year", year: Number(value) };
      const month = word.length >= 3 ? MONTHS.findIndex((m) => m.startsWith(word)) : -1;
      return month >= 0 ? { kind: "month", month: month + 1 } : undefined;
    }
    case "before": {
      const days = period(value);
      return days && { kind: "before", date: days[0] };
    }
    case "after": {
      const days = period(value);
      return days && { kind: "after", date: days[1] };
    }
    case "at":
      return words.length > 0 ? { kind: "at", words } : undefined;
    case "hour": {
      const found = /^(\d{1,2})(?:-(\d{1,2}))?$/.exec(value);
      const [from, to] = [Number(found?.[1]), Number(found?.[2] ?? found?.[1])];
      return found && from < 24 && to < 24 ? { kind: "hour", from, to } : undefined;
    }
    case "has":
      return word === "sketch" || word === "place" ? { kind: "has", what: word } : undefined;
    case "is":
      return word === "reply" || word === "pinned" || word === "night"
        ? { kind: "is", what: word }
        : undefined;
    case "weather":
      return WEATHERS.includes(word) ? { kind: "weather", weather: word } : undefined;
    default:
      return undefined;
  }
}

/** One piece of what was typed: an optional `-`, an optional `name:`, and a word or a "quoted run". */
const PIECE = /(-?)(?:([a-z]+):)?(?:"([^"]*)"?|(\S+))/giu;

export function parseQuery(text: string): Query {
  const clauses: Clause[] = [];
  for (const [whole, minus, name, quoted, bare] of text.matchAll(PIECE)) {
    const not = minus === "-";
    const value = quoted ?? bare ?? "";
    const add = (term: Term) => clauses.push({ term, not });
    const named = name ? filter(name.toLowerCase(), value) : undefined;
    if (named) {
      add(named);
      continue;
    }
    // Not a filter after all: everything typed, name and colon too, is words.
    const typed = name ? whole.slice(not ? 1 : 0) : value;
    if (!name && quoted === undefined && /^#[^#]/.test(typed) && tokens(typed).length === 1) {
      add({ kind: "tag", tag: tokens(typed)[0] as string });
      continue;
    }
    const words = tokens(typed);
    if (words.length === 0) continue;
    if (quoted !== undefined && !name) add({ kind: "phrase", words });
    // A word that folds to several ("don't") is those words side by side.
    else if (words.length > 1 && !name) add({ kind: "phrase", words });
    else for (const word of words) add({ kind: "word", word });
  }
  return { clauses };
}

/** Whether a query asks for anything. */
export const isEmpty = (query: Query) => query.clauses.every((clause) => clause.not);

// ── a filter put into a query by a control (spec 11) ───────────────────────
const term = (key: string) => new RegExp(`(^|\\s)-?${key}:("[^"]*"?|\\S*)`, "gi");
/** What a query asks of a filter (`at`, `hour`, `weather`, `before`, `after`), without its quotes; nothing when it does not ask. */
export function filterOf(query: string, key: string): string | undefined {
  const found = [...query.matchAll(term(key))].at(-1);
  return found?.[2]?.replace(/"/g, "");
}
/** The query with a filter set to a value, in place of any it had; or with none, taken out. */
export function withFilter(query: string, key: string, value: string | undefined): string {
  const rest = query.replace(term(key), " ").replace(/\s+/g, " ").trim();
  if (!value) return rest;
  const said = /\s/.test(value) ? `"${value.replace(/"/g, "")}"` : value;
  return `${rest} ${key}:${said}`.trim();
}
