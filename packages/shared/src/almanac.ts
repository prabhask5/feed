// The almanac's arithmetic (spec 12): what a year of thoughts adds up to, and what a life of
// years does. A year is worked out from its thoughts alone; a life is worked out from its
// years, so that when a thought changes only its year is counted again. Days, hours and years
// are the thought's own: the calendar and the clock where it was written.
//
// The same figures are computed by plain SQL in tests/db/almanac.test.ts; the two are held
// together on one invented archive.
import { distanceKm } from "./geo.ts";
import { tokens } from "./search/fold.ts";
import { tagsOf } from "./tags.ts";
import type { Thought } from "./thought.ts";
import { wallTime } from "./time.ts";

/** A thought as the almanac needs it. */
export interface StatThought {
  id: string;
  body: string;
  /** `YYYY-MM-DD` where it was written. */
  localDate: string;
  /** Minutes after midnight on the clock where it was written. */
  minutes: number;
  writtenAt: number;
  sketchId: string | null;
  place: string | null;
  lat: number | null;
  lng: number | null;
}

export function statThought(thought: Thought): StatThought {
  return {
    id: thought.id,
    body: thought.body,
    localDate: thought.localDate,
    minutes: wallTime(thought.writtenAt, thought.tz).minutes,
    writtenAt: thought.writtenAt,
    sketchId: thought.sketchId,
    place: thought.place,
    lat: thought.lat,
    lng: thought.lng,
  };
}

/** The day is taken to turn at four in the morning: before it is still last night. */
export const DAY_TURNS_AT = 4 * 60;
/** How long after the turn of the day a thought was written, in minutes: 0 is 04:00, 1439 is 03:59. */
export const intoTheDay = (minutes: number) => (minutes - DAY_TURNS_AT + 1440) % 1440;

/** Words too common to say anything about a year. English, for now. */
const STOP = new Set(
  (
    "a about after again all also am an and any are as at be because been before being but by can could did do does doing " +
    "don down each even for from get go going got had has have having he her here hers him his how i if in into is it its " +
    "just like me more most much my no nor not now of off on once one only or other our out over own really s same she so " +
    "some still such t than that the their them then there these they this those through to too under until up very was we " +
    "were what when where which while who why will with would you your"
  ).split(" "),
);
/** Whether a word is one the almanac counts: three letters or more, not a number, not too common. */
export const countsAsWord = (word: string) =>
  word.length >= 3 && !STOP.has(word) && !/^\d+$/.test(word);

/** A thought, named with what it is being remembered for. */
export interface Pick {
  id: string;
  /** What decided it: the moment, or minutes into the day, or a count of words. */
  by: number;
  writtenAt: number;
}
export interface PlaceCount {
  name: string;
  count: number;
  /** Where it is, as its first thought with coordinates has it. */
  lat: number | null;
  lng: number | null;
  /** The day of its first thought in this year. */
  first: string;
}

export interface YearStats {
  year: number;
  thoughts: number;
  words: number;
  /** The thoughts with a drawing, in the order of time. */
  sketches: string[];
  first: Pick | null;
  last: Pick | null;
  /** The thought written soonest after four in the morning, and the one written latest before it. */
  earliest: Pick | null;
  latest: Pick | null;
  longest: Pick | null;
  /** How many thoughts on each day that has any. */
  days: Record<string, number>;
  hours: number[];
  /** Monday first. */
  weekdays: number[];
  /** January first. */
  months: number[];
  /** By count, then by name. */
  places: PlaceCount[];
  tags: [tag: string, count: number][];
  /** Every counted word of the year with how often it was written. */
  wordCounts: Record<string, number>;
}

/** The better of two picks: the lower `by` (or the higher, with `most`); then the earlier written; then by id. */
function better(a: Pick | null, b: Pick, most = false): Pick {
  if (!a) return b;
  if (a.by !== b.by) return (most ? b.by > a.by : b.by < a.by) ? b : a;
  if (a.writtenAt !== b.writtenAt) return b.writtenAt < a.writtenAt ? b : a;
  return b.id < a.id ? b : a;
}
const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
const byCount = <T extends { count: number; name: string }>(a: T, b: T) =>
  b.count - a.count || (a.name < b.name ? -1 : 1);

/** What one year's thoughts add up to. `thoughts` are those whose own date is in `year`. */
export function yearStats(year: number, thoughts: readonly StatThought[]): YearStats {
  const stats: YearStats = {
    year,
    thoughts: 0,
    words: 0,
    sketches: [],
    first: null,
    last: null,
    earliest: null,
    latest: null,
    longest: null,
    days: {},
    hours: Array<number>(24).fill(0),
    weekdays: Array<number>(7).fill(0),
    months: Array<number>(12).fill(0),
    places: [],
    tags: [],
    wordCounts: {},
  };
  const places = new Map<string, PlaceCount & { at: number }>();
  const tags = new Map<string, number>();
  const drawn: [number, string, string][] = [];
  for (const t of thoughts) {
    const words = tokens(t.body);
    stats.thoughts++;
    stats.words += words.length;
    if (t.sketchId) drawn.push([t.writtenAt, t.id, t.id]);
    stats.first = better(stats.first, { id: t.id, by: t.writtenAt, writtenAt: t.writtenAt });
    stats.last = better(stats.last, { id: t.id, by: t.writtenAt, writtenAt: t.writtenAt }, true);
    stats.earliest = better(stats.earliest, {
      id: t.id,
      by: intoTheDay(t.minutes),
      writtenAt: t.writtenAt,
    });
    stats.latest = better(
      stats.latest,
      { id: t.id, by: intoTheDay(t.minutes), writtenAt: t.writtenAt },
      true,
    );
    stats.longest = better(
      stats.longest,
      { id: t.id, by: words.length, writtenAt: t.writtenAt },
      true,
    );
    stats.days[t.localDate] = (stats.days[t.localDate] ?? 0) + 1;
    (stats.hours[Math.floor(t.minutes / 60)] as number)++;
    (stats.weekdays[weekday(t.localDate)] as number)++;
    (stats.months[Number(t.localDate.slice(5, 7)) - 1] as number)++;
    if (t.place) {
      const place = places.get(t.place) ?? {
        name: t.place,
        count: 0,
        lat: null,
        lng: null,
        first: t.localDate,
        at: Infinity,
      };
      place.count++;
      if (t.localDate < place.first) place.first = t.localDate;
      // Where it is: as its earliest thought with coordinates says.
      if (t.lat !== null && t.lng !== null && t.writtenAt < place.at)
        [place.lat, place.lng, place.at] = [t.lat, t.lng, t.writtenAt];
      places.set(t.place, place);
    }
    for (const tag of tagsOf(t.body)) tags.set(tag, (tags.get(tag) ?? 0) + 1);
    for (const word of words) {
      if (countsAsWord(word)) stats.wordCounts[word] = (stats.wordCounts[word] ?? 0) + 1;
    }
  }
  stats.sketches = drawn
    .sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1))
    .map(([, , id]) => id);
  stats.places = [...places.values()]
    .map(({ name, count, lat, lng, first }) => ({ name, count, lat, lng, first }))
    .sort(byCount);
  stats.tags = [...tags].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return stats;
}

/** The day with the most thoughts: the earliest of them, when several have as many. */
export function busiestDay(days: Record<string, number>): { date: string; count: number } | null {
  let best: { date: string; count: number } | null = null;
  for (const [date, count] of Object.entries(days)) {
    if (!best || count > best.count || (count === best.count && date < best.date))
      best = { date, count };
  }
  return best;
}

export interface LifeStats {
  /** Each year that has thoughts, in order, with how many. */
  years: [year: number, thoughts: number][];
  thoughts: number;
  words: number;
  sketches: number;
  /** Days with at least one thought. */
  activeDays: number;
  /** From the first year to the last, both counted. */
  yearsKept: number;
  first: Pick | null;
  last: Pick | null;
  earliest: Pick | null;
  latest: Pick | null;
  longest: Pick | null;
  busiest: { date: string; count: number } | null;
  /** The longest run of days with nothing written, between two days that have something. */
  quiet: { from: string; to: string; days: number } | null;
  hours: number[];
  weekdays: number[];
  months: number[];
  /** Every week that has thoughts, by its Monday, with how many. */
  weeks: Record<string, number>;
  places: PlaceCount[];
  /** The place with the most thoughts, and the place farthest from it. */
  home: PlaceCount | null;
  farthest: { place: PlaceCount; km: number } | null;
  /** The most written of the counted words. */
  words_: [word: string, count: number][];
  tagsByYear: [year: number, tags: [string, number][]][];
}

const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
const dayOf = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

/** What a life adds up to, from its years. */
export function lifeStats(years: readonly YearStats[], topWords = 40): LifeStats {
  const kept = years.filter((y) => y.thoughts > 0).sort((a, b) => a.year - b.year);
  const life: LifeStats = {
    years: kept.map((y) => [y.year, y.thoughts]),
    thoughts: 0,
    words: 0,
    sketches: 0,
    activeDays: 0,
    yearsKept: kept.length ? (kept.at(-1) as YearStats).year - (kept[0] as YearStats).year + 1 : 0,
    first: null,
    last: null,
    earliest: null,
    latest: null,
    longest: null,
    busiest: null,
    quiet: null,
    hours: Array<number>(24).fill(0),
    weekdays: Array<number>(7).fill(0),
    months: Array<number>(12).fill(0),
    weeks: {},
    places: [],
    home: null,
    farthest: null,
    words_: [],
    tagsByYear: kept.map((y) => [y.year, y.tags]),
  };
  const places = new Map<string, PlaceCount>();
  const words = new Map<string, number>();
  const days: string[] = [];
  for (const y of kept) {
    life.thoughts += y.thoughts;
    life.words += y.words;
    life.sketches += y.sketches.length;
    for (const [pick, most] of [
      ["first", false],
      ["last", true],
      ["earliest", false],
      ["latest", true],
      ["longest", true],
    ] as const) {
      if (y[pick]) life[pick] = better(life[pick], y[pick] as Pick, most);
    }
    y.hours.forEach((n, i) => ((life.hours[i] as number) += n));
    y.weekdays.forEach((n, i) => ((life.weekdays[i] as number) += n));
    y.months.forEach((n, i) => ((life.months[i] as number) += n));
    for (const [date, count] of Object.entries(y.days)) {
      days.push(date);
      if (
        !life.busiest ||
        count > life.busiest.count ||
        (count === life.busiest.count && date < life.busiest.date)
      )
        life.busiest = { date, count };
      const monday = dayOf(dayNumber(date) - weekday(date));
      life.weeks[monday] = (life.weeks[monday] ?? 0) + count;
    }
    // Years in order: a place keeps where and when it was first.
    for (const place of y.places) {
      const known = places.get(place.name);
      if (!known) places.set(place.name, { ...place });
      else {
        known.count += place.count;
        if (known.lat === null) [known.lat, known.lng] = [place.lat, place.lng];
      }
    }
    for (const [word, count] of Object.entries(y.wordCounts))
      words.set(word, (words.get(word) ?? 0) + count);
  }
  life.activeDays = days.length;
  days.sort();
  for (let i = 1; i < days.length; i++) {
    const gap = dayNumber(days[i] as string) - dayNumber(days[i - 1] as string) - 1;
    if (gap > 0 && (!life.quiet || gap > life.quiet.days))
      life.quiet = {
        from: dayOf(dayNumber(days[i - 1] as string) + 1),
        to: dayOf(dayNumber(days[i] as string) - 1),
        days: gap,
      };
  }
  life.places = [...places.values()].sort(byCount);
  life.home = life.places[0] ?? null;
  const home = life.home;
  if (home && home.lat !== null && home.lng !== null) {
    for (const place of life.places) {
      if (place === home || place.lat === null || place.lng === null) continue;
      const km = distanceKm(home.lat, home.lng, place.lat, place.lng);
      if (!life.farthest || km > life.farthest.km) life.farthest = { place, km };
    }
  }
  life.words_ = [...words].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, topWords);
  return life;
}

/**
 * The words that were this year's more than any other year's: each counted word of the year
 * with how much likelier it was here than in the owner's other years (the log of the odds
 * ratio, with one added to every count so that a word new this year is not infinitely so).
 * Only words written at least `atLeast` times in the year.
 */
export function definingWords(
  year: YearStats,
  others: readonly YearStats[],
  n = 24,
  atLeast = 3,
): { word: string; weight: number; count: number }[] {
  const elsewhere = new Map<string, number>();
  let [here, there] = [0, 0];
  for (const count of Object.values(year.wordCounts)) here += count;
  for (const other of others) {
    if (other.year === year.year) continue;
    for (const [word, count] of Object.entries(other.wordCounts)) {
      elsewhere.set(word, (elsewhere.get(word) ?? 0) + count);
      there += count;
    }
  }
  return Object.entries(year.wordCounts)
    .filter(([, count]) => count >= atLeast)
    .map(([word, count]) => {
      const [a, b] = [count + 1, (elsewhere.get(word) ?? 0) + 1];
      const weight =
        Math.log(a / (here - count + 1)) - Math.log(b / (there - (elsewhere.get(word) ?? 0) + 1));
      return { word, weight, count };
    })
    .filter((each) => each.weight > 0)
    .sort((a, b) => b.weight - a.weight || b.count - a.count || (a.word < b.word ? -1 : 1))
    .slice(0, n);
}

/** The places first written at in a year: those no earlier year has. */
export function newPlaces(year: YearStats, all: readonly YearStats[]): PlaceCount[] {
  const before = new Set(
    all
      .filter((other) => other.year < year.year)
      .flatMap((other) => other.places.map((place) => place.name)),
  );
  return year.places
    .filter((place) => !before.has(place.name))
    .sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : a.name < b.name ? -1 : 1));
}
