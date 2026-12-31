// The two jobs that ask somebody else something (spec 10, spec 05): a neighbourhood's name
// from a geocoder, and the weather from Open-Meteo. Both are off until the owner switches
// them on, send only coordinates (and for weather a date), and never thought text. They are
// written against what they need of the database and the network, so that tests can stand
// in for both.
import { type ThoughtWeather, weatherKind } from "@feed/shared/weather";

interface OutsideSettings {
  place_refine: boolean;
  weather: boolean;
}

export interface Net {
  fetch: typeof fetch;
  /** Waits. In tests, a clock that only counts. */
  wait: (ms: number) => Promise<void>;
  now: () => number;
}

/** After so many answers in one run that say nothing, whoever is asked is unwell, and is asked later. */
const ENOUGH = 3;
/**
 * What an answer says; nothing, when it is no answer: the service is unwell, it was cut off half way, or
 * something in between has answered with a page of its own.
 */
async function said<T extends object>(answer: Response): Promise<T | undefined> {
  if (!answer.ok) return undefined;
  const body: unknown = await answer.json().catch(() => undefined);
  return typeof body === "object" && body !== null ? (body as T) : undefined;
}

// ── place refinement ────────────────────────────────────────────────────────
interface PlaceToRefine {
  id: string;
  lat: number;
  lng: number;
}
export interface RefineDb {
  settings(): Promise<OutsideSettings | null>;
  /** Places the device named that still have coordinates, oldest first. */
  unrefined(limit: number): Promise<PlaceToRefine[]>;
  /** Gives the place its name from the geocoder, unless the owner has named it meanwhile. */
  refine(id: string, name: string): Promise<void>;
  /** Marks a place the geocoder has no better name for, so that it is not asked about again. */
  keep(id: string): Promise<void>;
}

/** Nominatim's usage policy: at most one request a second. */
export const GEOCODER_GAP_MS = 1100;
/** Coordinates are asked about to three decimal places (about 110 m): one answer per spot. */
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const answers = new Map<string, string | null>();
/** Test hook: forget what the geocoder has said. */
export const forgetGeocoderAnswers = () => answers.clear();

type Address = Partial<
  Record<
    | "neighbourhood"
    | "quarter"
    | "suburb"
    | "hamlet"
    | "village"
    | "town"
    | "city"
    | "municipality"
    | "county"
    | "state",
    string
  >
>;
/** "Williamsburg, New York": the smallest named part, and the town it is in. */
export function nameFromAddress(address: Address | undefined): string | null {
  if (!address) return null;
  const small = address.neighbourhood ?? address.quarter ?? address.suburb ?? address.hamlet;
  const town = address.city ?? address.town ?? address.village ?? address.municipality;
  const parts = [small, town ?? address.county ?? address.state].filter(
    (part, i, all): part is string => !!part && all.indexOf(part) === i,
  );
  // A town's name alone is what the device already had.
  return small && parts.length > 0 ? parts.join(", ").slice(0, 200) : null;
}

export async function refinePlaces(
  db: RefineDb,
  net: Net,
  options: { url: string; userAgent: string; limit?: number },
): Promise<{ asked: number; refined: number }> {
  const done = { asked: 0, refined: 0 };
  if (!(await db.settings())?.place_refine) return done;
  let failures = 0;
  for (const place of await db.unrefined(options.limit ?? 30)) {
    const [lat, lng] = [round3(place.lat), round3(place.lng)];
    const key = `${lat},${lng}`;
    let name = answers.get(key);
    if (name === undefined) {
      if (done.asked > 0) await net.wait(GEOCODER_GAP_MS);
      done.asked++;
      const address = `${options.url.replace(/\/$/, "")}/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${lat}&lon=${lng}`;
      let answer: Response;
      try {
        answer = await net.fetch(address, {
          headers: { "User-Agent": options.userAgent, Accept: "application/json" },
        });
      } catch {
        // The geocoder cannot be reached: the rest waits for the next run.
        break;
      }
      // Busy, or refusing: stop asking for now.
      if (answer.status >= 400 && answer.status < 500) break;
      const told = await said<{ address?: Address }>(answer);
      if (!told) {
        // This place is asked about again next time; the ones after it need not wait for that.
        if (++failures >= ENOUGH) break;
        continue;
      }
      name = nameFromAddress(told.address);
      answers.set(key, name);
    }
    if (name) {
      await db.refine(place.id, name);
      done.refined++;
    } else await db.keep(place.id);
  }
  return done;
}

// ── weather ─────────────────────────────────────────────────────────────────
export interface ThoughtToWeather {
  id: string;
  lat: number;
  lng: number;
  /** ISO moment. */
  written_at: string;
}
export interface WeatherDb {
  settings(): Promise<OutsideSettings | null>;
  /** Thoughts with coordinates and no weather yet, newest first. */
  withoutWeather(limit: number): Promise<ThoughtToWeather[]>;
  setWeather(id: string, weather: ThoughtWeather): Promise<void>;
}

const HOUR = 3_600_000;
/**
 * Thoughts of the last week are asked of the forecast endpoint, which also has the days just
 * gone; older ones of the archive, which is some days behind and answers 500 for days it
 * does not have yet (checked against Open-Meteo, ARCHITECTURE.md § Outside programs).
 */
const RECENT_MS = 7 * 24 * HOUR;
/** The archive is a few days behind: a thought it has nothing for is left to be asked about again until then. */
const SETTLED_MS = 14 * 24 * HOUR;
const WEATHER_GAP_MS = 250;
const round1 = (n: number) => Math.round(n * 10) / 10;

interface Hourly {
  hourly?: {
    time?: string[];
    temperature_2m?: (number | null)[];
    weather_code?: (number | null)[];
    wind_speed_10m?: (number | null)[];
  };
}

export async function fillWeather(
  db: WeatherDb,
  net: Net,
  options: { forecastUrl: string; archiveUrl: string; limit?: number },
): Promise<{ asked: number; filled: number }> {
  const done = { asked: 0, filled: 0 };
  if (!(await db.settings())?.weather) return done;
  // One question for all the thoughts of a day at a spot (a tenth of a degree: about 11 km).
  const days = new Map<
    string,
    { lat: number; lng: number; date: string; recent: boolean; thoughts: ThoughtToWeather[] }
  >();
  for (const thought of await db.withoutWeather(options.limit ?? 60)) {
    const [lat, lng] = [round1(thought.lat), round1(thought.lng)];
    const date = new Date(thought.written_at).toISOString().slice(0, 10);
    const key = `${lat},${lng},${date}`;
    const day = days.get(key) ?? { lat, lng, date, recent: false, thoughts: [] };
    day.recent ||= net.now() - Date.parse(thought.written_at) <= RECENT_MS;
    day.thoughts.push(thought);
    days.set(key, day);
  }
  let failures = 0;
  for (const day of days.values()) {
    if (done.asked > 0) await net.wait(WEATHER_GAP_MS);
    done.asked++;
    const base = (day.recent ? options.forecastUrl : options.archiveUrl).replace(/\/$/, "");
    const address = `${base}?latitude=${day.lat}&longitude=${day.lng}&start_date=${day.date}&end_date=${day.date}&hourly=temperature_2m,weather_code,wind_speed_10m&timezone=UTC`;
    let answer: Response;
    try {
      answer = await net.fetch(address, { headers: { Accept: "application/json" } });
    } catch {
      break;
    }
    // 400 is an answer: there is no weather of that day. Any other refusal, and being told to slow
    // down, is meant for all of them: stop. Unwell about this day: the other days are still asked,
    // unless it is unwell about everything.
    const isNone = answer.status === 400;
    if (answer.status > 400 && answer.status < 500) break;
    const told = isNone ? {} : await said<Hourly>(answer);
    if (!told) {
      if (++failures >= ENOUGH) break;
      // Nothing is settled by a failure: these thoughts are asked about again next time.
      continue;
    }
    const hourly = told.hourly;
    for (const thought of day.thoughts) {
      // The hour the thought was written in, by UTC, as the answer is.
      const hour = new Date(thought.written_at).getUTCHours();
      const [code, temp, wind] = [
        hourly?.weather_code?.[hour],
        hourly?.temperature_2m?.[hour],
        hourly?.wind_speed_10m?.[hour],
      ];
      if (typeof code === "number") {
        await db.setWeather(thought.id, {
          kind: weatherKind(code, wind ?? 0),
          temp_c: typeof temp === "number" ? round1(temp) : null,
        });
        done.filled++;
      } else if (net.now() - Date.parse(thought.written_at) > SETTLED_MS) {
        // Old enough that the archive would have it if it ever will: not asked about again.
        await db.setWeather(thought.id, { kind: null, temp_c: null });
      }
    }
  }
  return done;
}
