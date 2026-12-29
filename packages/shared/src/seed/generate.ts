// Invented archives, generated from a seed. The same specification always gives the same
// archive, and any one day can be generated on its own, so the demo never has to hold or
// build a whole life at once.
import { type Thought, type ThoughtSource } from "../thought.ts";
import { dateOfDay, dayNumber, momentAt } from "../time.ts";
import { KINDS, LISTS, SINGLES, type Kind } from "./corpus.ts";
import { AWAY, HOMES, type City } from "./places.ts";
import { mix, rng, uuidv7, type Rng } from "../rng.ts";

export interface ArchiveSpec {
  seed: number;
  /** The last day of the archive, YYYY-MM-DD. */
  end: string;
  years: number;
  /** Average thoughts per day over the whole archive. */
  perDay: number;
  /** How many the last days have, whatever the dice say; the last of them is the last day. */
  lastDays?: readonly number[];
}

const PRESETS = {
  /** Two years, about 1,500 thoughts. */
  small: { seed: 7, years: 2, perDay: 2.05 },
  /** Ten years, about 12,000 thoughts: what the demo and the visual baselines show. */
  demo: { seed: 2016, years: 10, perDay: 3.29, lastDays: [1, 3] },
  /** Forty years, 200,000 thoughts: what the performance budgets are measured on. */
  large: { seed: 1986, years: 40, perDay: 13.72 },
} as const;

export type ArchiveName = keyof typeof PRESETS;

export function archive(name: ArchiveName, end: string): ArchiveSpec {
  return { ...PRESETS[name], end };
}

/** Share of weeks in which nothing is written. */
const SILENT_WEEKS = 0.06;
/** Share of thoughts that carry a sketch; one in five of those is a sketch alone. */
const SKETCHES = 0.05;
/** How likely a thought is to be written in each hour of the day. */
const HOURS = [1, 0.6, 0.4, 0.2, 0.3, 1, 3, 6, 8, 6, 4, 4, 6, 5, 4, 4, 4, 5, 6, 7, 8, 9, 7, 3];
const HOURS_TOTAL = HOURS.reduce((a, b) => a + b, 0);
const TRIP_KIND: Kind = { template: "{trip}", weight: 1 };
const HOME_ONLY = /\{(local|work|dog|piano|run)\}/;
const REPLY_AFTER = 0.05;

interface Plan {
  start: number;
  days: number;
  /** Average thoughts per day before the once-only thoughts are added. */
  mean: number;
  trips: Map<number, City>;
  singles: Map<number, number[]>;
}

const plans = new Map<string, Plan>();

function plan(spec: ArchiveSpec): Plan {
  const key = `${spec.seed}|${spec.end}|${spec.years}|${spec.perDay}`;
  const known = plans.get(key);
  if (known) return known;

  const days = Math.round(spec.years * 365.25);
  const start = dayNumber(spec.end) - days + 1;
  const r = rng(mix(spec.seed, days, 4));

  const trips = new Map<number, City>();
  for (let year = 0; year < Math.ceil(spec.years); year++) {
    for (let trip = 0; trip < 3; trip++) {
      const city = r.pick(AWAY);
      const first = start + year * 365 + r.int(350);
      const length = 3 + r.int(7);
      for (let d = first; d < first + length && d < start + days; d++) trips.set(d, city);
    }
  }

  const singles = new Map<number, number[]>();
  SINGLES.forEach((_, index) => {
    const day = start + r.int(days);
    singles.set(day, [...(singles.get(day) ?? []), index]);
  });

  const mean = Math.max(0, spec.perDay - SINGLES.length / days) / (1 - SILENT_WEEKS);
  const made: Plan = { start, days, mean, trips, singles };
  plans.set(key, made);
  return made;
}

function poisson(mean: number, r: Rng): number {
  // Knuth's method underflows for a large mean, so a busy day is the sum of smaller draws.
  let n = 0;
  for (let left = mean; left > 0; left -= 8) {
    const limit = Math.exp(-Math.min(8, left));
    for (let p = r.next(); p > limit; p *= r.next()) n++;
  }
  return n;
}

function inArchive(p: Plan, day: number): boolean {
  return day >= p.start && day < p.start + p.days;
}

/** The first day of the archive, YYYY-MM-DD. */
export function archiveStart(spec: ArchiveSpec): string {
  return dateOfDay(plan(spec).start);
}

/** How many thoughts were written on a date. */
export function dayCount(spec: ArchiveSpec, date: string): number {
  return countOn(spec, plan(spec), dayNumber(date));
}

/** What `lastDays` says of a day, if it is one of them. */
function said(spec: ArchiveSpec, p: Plan, day: number): number | undefined {
  return spec.lastDays?.at(day - (p.start + p.days));
}

function countOn(spec: ArchiveSpec, p: Plan, day: number): number {
  if (!inArchive(p, day)) return 0;
  const week = rng(mix(spec.seed, Math.floor(day / 7), 2));
  const silent = week.chance(SILENT_WEEKS);
  const liveliness = 0.4 + 1.2 * week.next();
  const written = silent ? 0 : poisson(p.mean * liveliness, rng(mix(spec.seed, day, 1)));
  // The demo opens on its last day, which is today, and one of its journeys throws away the only
  // thought of yesterday: neither may hang on what the dice say of the date.
  return said(spec, p, day) ?? written + (p.singles.get(day)?.length ?? 0);
}

type PartOfDay = "dawn" | "morning" | "afternoon" | "evening" | "night";

function partOfDay(hour: number): PartOfDay {
  if (hour >= 4 && hour < 7) return "dawn";
  if (hour >= 7 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "evening";
  return "night";
}

function season(month: number, city: City): string {
  const northern = (city.spots[0]?.lat ?? 0) >= 0;
  const m = northern ? month : (month + 6) % 12;
  if (m <= 1 || m === 11) return "winter";
  if (m <= 4) return "spring";
  if (m <= 7) return "summer";
  return "autumn";
}

interface Scene {
  part: PartOfDay;
  season: string;
  home: number;
  city: string;
}

function listFor(slot: string, scene: Scene): readonly string[] {
  if (slot === "city") return [scene.city];
  const name =
    slot === "weather"
      ? `weather.${scene.season}`
      : slot === "time"
        ? `time.${scene.part}`
        : slot === "local" || slot === "work"
          ? `${slot}@${scene.home}`
          : slot;
  const list = LISTS[name];
  if (!list) throw new Error(`The corpus has no list named "${name}".`);
  return list;
}

/** Fills a template's slots. A line is not used twice in one thought. */
function fill(template: string, scene: Scene, r: Rng, used = new Set<string>()): string {
  return template.replace(/\{(\w+)\}/g, (_, slot: string) => {
    const list = listFor(slot, scene);
    let line = r.pick(list);
    for (let tries = 0; used.has(line) && tries < 6; tries++) line = r.pick(list);
    used.add(line);
    return fill(line, scene, r, used);
  });
}

function weighted<T extends { weight: number }>(items: readonly T[], r: Rng): T {
  let at = r.next() * items.reduce((sum, item) => sum + item.weight, 0);
  for (const item of items) {
    at -= item.weight;
    if (at < 0) return item;
  }
  return items[items.length - 1] as T;
}

function homeAt(position: number): number {
  let edge = 0;
  for (let i = 0; i < HOMES.length; i++) {
    edge += (HOMES[i] as (typeof HOMES)[number]).share;
    if (position < edge) return i;
  }
  return HOMES.length - 1;
}

interface Draft extends Thought {
  /** For a reply: the day whose first thought it answers. */
  replyDay: number | null;
}

function draftsOn(spec: ArchiveSpec, p: Plan, day: number): Draft[] {
  const count = countOn(spec, p, day);
  if (count === 0) return [];
  const r = rng(mix(spec.seed, day, 3));
  const date = dateOfDay(day);
  const month = Number(date.slice(5, 7)) - 1;
  const position = (day - p.start) / Math.max(1, p.days - 1);
  const home = homeAt(position);
  const away = p.trips.get(day);
  const city = away ?? (HOMES[home] as City);
  const kinds = KINDS.filter(
    (k) =>
      position >= (k.from ?? 0) &&
      position <= (k.until ?? 1) &&
      !(away && HOME_ONLY.test(k.template)),
  );

  const seconds = Array.from({ length: count }, () => {
    let at = r.next() * HOURS_TOTAL;
    let hour = 0;
    while (hour < 23 && at >= (HOURS[hour] as number)) at -= HOURS[hour++] as number;
    return hour * 3600 + r.int(3600);
  }).sort((a, b) => a - b);

  const once = new Map<number, number>();
  const firstOnce = r.int(count);
  (p.singles.get(day) ?? []).forEach((line, i) => once.set((firstOnce + i) % count, line));

  return seconds.map((second, index) => {
    const hour = Math.floor(second / 3600);
    const scene: Scene = {
      part: partOfDay(hour),
      season: season(month, city),
      home,
      city: city.name,
    };
    const writtenAt =
      momentAt(date, Math.floor(second / 60), city.tz) + (second % 60) * 1000 + r.int(1000);
    const single = once.get(index);
    const reply = single === undefined && position > REPLY_AFTER && r.chance(0.02);
    const body =
      single !== undefined
        ? (SINGLES[single] as string)
        : fill(
            reply
              ? "{reply}{tail}"
              : (away && r.chance(0.55) ? TRIP_KIND : weighted(kinds, r)).template,
            scene,
            r,
          );
    const sketched = r.chance(SKETCHES);
    const spot = r.chance(0.72) ? r.pick(city.spots) : null;
    const jitter = () => (r.next() - 0.5) * 0.004;
    const source: ThoughtSource = r.chance(0.95) ? "app" : r.chance(0.8) ? "shortcut" : "api";
    return {
      id: uuidv7(writtenAt, r),
      // (A day that is counted on is read too: its thoughts have words.)
      body:
        sketched && single === undefined && !reply && r.chance(0.2) && !said(spec, p, day)
          ? ""
          : body,
      writtenAt,
      tz: city.tz,
      localDate: date,
      lat: spot ? Number((spot.lat + jitter()).toFixed(5)) : null,
      lng: spot ? Number((spot.lng + jitter()).toFixed(5)) : null,
      place: spot ? spot.name : null,
      sketchId: sketched ? uuidv7(writtenAt, r) : null,
      replyTo: null,
      pinned: r.chance(0.0006),
      source,
      revision: r.chance(0.03) ? 2 + (r.chance(0.15) ? 1 : 0) : 1,
      replyDay: reply ? p.start + r.int(day - p.start) : null,
    };
  });
}

function thoughtsOn(spec: ArchiveSpec, p: Plan, day: number): Thought[] {
  return draftsOn(spec, p, day).map(({ replyDay, ...thought }) => {
    if (replyDay === null) return thought;
    // The thought answered is the first one written on that day, or on the next day that has one.
    for (let d = replyDay; d < day && d < replyDay + 30; d++) {
      const target = draftsOn(spec, p, d)[0];
      if (target) return { ...thought, replyTo: target.id };
    }
    return thought;
  });
}

/** The thoughts written on a date, oldest first. */
export function generateDay(spec: ArchiveSpec, date: string): Thought[] {
  return thoughtsOn(spec, plan(spec), dayNumber(date));
}

/** The whole archive, newest first. */
export function generateArchive(spec: ArchiveSpec): Thought[] {
  const p = plan(spec);
  const all: Thought[] = [];
  for (let day = p.start + p.days - 1; day >= p.start; day--) {
    const written = thoughtsOn(spec, p, day);
    for (let i = written.length - 1; i >= 0; i--) all.push(written[i] as Thought);
  }
  // Days are local dates, so around a change of time zone they overlap in time.
  return all.sort((a, b) => b.writtenAt - a.writtenAt);
}
