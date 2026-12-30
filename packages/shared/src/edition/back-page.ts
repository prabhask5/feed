// The back page (spec 23): a year as a crossword, a square a day, and three clues whose answers
// are what the year's thoughts add up to. The clues are chosen by the date alone, so that every
// device, and the API, asks the same three on the same day.
import { stopWordsOf } from "../stopwords.ts";
import { dateOfDay, dayNumber } from "../time.ts";
import { tokens } from "../search/fold.ts";
import { type Entry } from "./paper.ts";
import { DAYS, MONTHS, weekday } from "./words.ts";

/** A day with a thought in it, and one without. */
export type Square = "written" | "quiet";

export const CLUE_KINDS = [
  "weekday",
  "hour",
  "place",
  "month",
  "sky",
  "word",
  "longest",
  "quiet",
] as const;
export type ClueKind = (typeof CLUE_KINDS)[number];

export interface Clue {
  kind: ClueKind;
  clue: string;
  /** What goes in the boxes, in capitals. A space is a gap between them. */
  answer: string;
  /** What is said beside it once it is solved. */
  note: string;
}

export interface BackPage {
  year: number;
  thoughts: number;
  /** From 1 January to the last day of the year, or to today in this one. */
  squares: Square[];
  /** Days with a thought in them. */
  written: number;
  /** None while there is too little to go on. */
  clues: Clue[];
}

/** Under this many thoughts a year has no clues yet. */
export const ENOUGH = 10;
/** The most boxes a row has room for on a phone. */
const LONGEST_ANSWER = 13;
const CLUES = 3;

const HOURS = [
  "TWELVE",
  "ONE",
  "TWO",
  "THREE",
  "FOUR",
  "FIVE",
  "SIX",
  "SEVEN",
  "EIGHT",
  "NINE",
  "TEN",
  "ELEVEN",
];
const TENS = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"];
const TEENS = [
  ...["", ...HOURS.slice(1)],
  "TWELVE",
  "THIRTEEN",
  "FOURTEEN",
  "FIFTEEN",
  "SIXTEEN",
  "SEVENTEEN",
  "EIGHTEEN",
  "NINETEEN",
];
/** A number as it goes in boxes: in words up to ninety-nine. */
function boxed(n: number): string {
  if (n < 20) return TEENS[n] as string;
  if (n > 99) return String(n);
  return `${TENS[Math.floor(n / 10)]} ${TEENS[n % 10]}`.trim();
}

/** A place as it goes in boxes: the first part of its name, if there is room for it. */
function placed(name: string): string | null {
  const answer = (name.split(",")[0] as string)
    .toUpperCase()
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .trim();
  return answer && [...answer].length <= LONGEST_ANSWER ? answer : null;
}

/** The key counted most often. Of two counted alike, the one that comes first in `order`. */
function most<K>(
  counts: ReadonlyMap<K, number>,
  order: (a: K, b: K) => number,
): [K, number] | null {
  let best: [K, number] | null = null;
  for (const [key, count] of counts)
    if (!best || count > best[1] || (count === best[1] && order(key, best[0]) < 0))
      best = [key, count];
  return best;
}
const ascending = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * A year's back page. `entries` are the year's thoughts, in any order; `today` is the owner's
 * date, which is also what the clues are chosen by.
 */
export function backPage(year: number, entries: readonly Entry[], today: string): BackPage {
  const first = dayNumber(`${year}-01-01`);
  const last = Math.min(dayNumber(`${year}-12-31`), dayNumber(today));
  const days = new Set(entries.map((entry) => entry.day));
  const squares: Square[] = [];
  for (let day = first; day <= last; day++)
    squares.push(days.has(dateOfDay(day)) ? "written" : "quiet");
  return {
    year,
    thoughts: entries.length,
    squares,
    written: days.size,
    clues: entries.length < ENOUGH ? [] : chosen(allClues(entries, squares, first), today),
  };
}

/** Three of the clues that can be asked, moving on by three every day. */
function chosen(clues: Clue[], today: string): Clue[] {
  const start = dayNumber(today) * CLUES + 2;
  return Array.from(
    { length: Math.min(CLUES, clues.length) },
    (_, i) => clues[(start + i) % clues.length] as Clue,
  );
}

function allClues(entries: readonly Entry[], squares: readonly Square[], first: number): Clue[] {
  const count = <K>(of: (entry: Entry) => K | null) => {
    const counts = new Map<K, number>();
    for (const entry of entries) {
      const key = of(entry);
      if (key !== null) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };
  const clues: Partial<Record<ClueKind, Omit<Clue, "kind">>> = {};
  const many = (n: number) => n.toLocaleString("en");
  const ofAll = (n: number) => `${many(n)} of ${many(entries.length)}`;

  // Monday first, as a week is read.
  const day = most(
    count((entry) => (weekday(entry.day) + 6) % 7),
    ascending,
  );
  if (day)
    clues.weekday = {
      clue: "Your busiest day of the week",
      answer: (DAYS[(day[0] + 1) % 7] as string).toUpperCase(),
      note: ofAll(day[1]),
    };

  const hour = most(
    count((entry) => Math.floor(entry.minutes / 60)),
    ascending,
  );
  if (hour)
    clues.hour = {
      clue: "The hour your head is loudest",
      answer: HOURS[hour[0] % 12] as string,
      note: `${many(hour[1])} came after ${((hour[0] + 11) % 12) + 1} ${hour[0] < 12 ? "am" : "pm"}`,
    };

  const place = most(
    count((entry) => entry.place),
    ascending,
  );
  const where = place && placed(place[0]);
  // (Two of a thousand are not most of it: places may have been switched on yesterday.)
  if (place && where && place[1] * 10 >= entries.length)
    clues.place = { clue: "Where most of it happens", answer: where, note: ofAll(place[1]) };

  const month = most(
    count((entry) => Number(entry.day.slice(5, 7)) - 1),
    ascending,
  );
  if (month)
    clues.month = {
      clue: "Your fullest month",
      answer: (MONTHS[month[0]] as string).toUpperCase(),
      note: `${many(month[1])} ${month[1] === 1 ? "thought" : "thoughts"}`,
    };

  const sky = most(
    count((entry) => entry.weather),
    ascending,
  );
  if (sky)
    clues.sky = {
      clue: "The sky you think best under",
      answer: sky[0].toUpperCase(),
      note: ofAll(sky[1]),
    };

  const word = favourite(entries);
  if (word)
    clues.word = {
      clue: "The word you keep coming back to",
      answer: word[0].toUpperCase(),
      note: `in ${many(word[1])} thoughts`,
    };

  // The longest thought that says where it was written; of two as long, the earlier.
  const longest = entries.reduce<Entry | null>((best, entry) => {
    if (!entry.place || !placed(entry.place)) return best;
    const more = best ? entry.body.length - best.body.length : 1;
    return more > 0 || (more === 0 && best && entry.writtenAt < best.writtenAt) ? entry : best;
  }, null);
  if (longest?.place)
    clues.longest = {
      clue: "Where your longest thought was written",
      answer: placed(longest.place) as string,
      note: `${longest.body.split(/\s+/).filter(Boolean).length} words`,
    };

  // A silence between two thoughts of the year, and not the days before the first of them.
  let quiet = { days: 0, end: 0 };
  let run = 0;
  for (let i = squares.indexOf("written"); i <= squares.lastIndexOf("written"); i++) {
    run = squares[i] === "quiet" ? run + 1 : 0;
    if (run > quiet.days) quiet = { days: run, end: i };
  }
  if (quiet.days > 1)
    clues.quiet = {
      clue: "Your longest quiet spell",
      answer: boxed(quiet.days),
      note: `days, in ${MONTHS[Number(dateOfDay(first + quiet.end).slice(5, 7)) - 1]}`,
    };

  return CLUE_KINDS.flatMap((kind) => (clues[kind] ? [{ kind, ...clues[kind] }] : []));
}

/** The word written most, of those with four letters or more that say something, in at least three thoughts. */
function favourite(entries: readonly Entry[]): [string, number] | null {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const words = tokens(entry.body);
    const little = stopWordsOf(words);
    // Once for each thought: a word said ten times in one is not what a year is about.
    for (const word of new Set(words)) {
      if ([...word].length < 4 || [...word].length > LONGEST_ANSWER) continue;
      if (little.has(word) || /^\d+$/.test(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  const word = most(counts, ascending);
  return word && word[1] >= 3 ? word : null;
}
