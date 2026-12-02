// The jobs that ask somebody else something (spec 10, spec 05), against a server of the
// test's own: what they send, how often, and that switched off they send nothing.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  fillWeather,
  forgetGeocoderAnswers,
  GEOCODER_GAP_MS,
  nameFromAddress,
  type Net,
  refinePlaces,
  type RefineDb,
  type ThoughtToWeather,
  type WeatherDb,
} from "@web/lib/server/outside.ts";
import { readWeather, temperature, type ThoughtWeather, weatherKind } from "@feed/shared/weather";

/** Every request that reached the outside world, and what it is answered. */
const seen: { url: URL; agent: string | undefined }[] = [];
let answer: (url: URL) => { status?: number; body: unknown } = () => ({ body: {} });
let server: Server;
let base: string;
beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://outside.example.com");
    seen.push({ url, agent: request.headers["user-agent"] });
    const { status = 200, body } = answer(url);
    response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => {
  seen.length = 0;
  answer = () => ({ body: {} });
  forgetGeocoderAnswers();
});

const NOW = Date.parse("2026-05-10T12:00:00Z");
/** A network whose waits are only counted. */
const net = () => {
  const waits: number[] = [];
  const made: Net = { fetch, wait: async (ms) => void waits.push(ms), now: () => NOW };
  return { made, waits };
};

describe("place refinement", () => {
  const places = [
    { id: "a", lat: 40.714244, lng: -73.961456 },
    { id: "b", lat: 40.714301, lng: -73.961412 },
    { id: "c", lat: 51.50741, lng: -0.12779 },
  ];
  const database = (on: boolean) => {
    const state = { refined: [] as [string, string][], kept: [] as string[] };
    const db: RefineDb = {
      settings: async () => ({ place_refine: on, weather: false }),
      unrefined: async () =>
        places.filter(
          (p) => !state.refined.some(([id]) => id === p.id) && !state.kept.includes(p.id),
        ),
      refine: async (id, name) => void state.refined.push([id, name]),
      keep: async (id) => void state.kept.push(id),
    };
    return { db, state };
  };
  const options = () => ({ url: `${base}/geocoder`, userAgent: "Feed/test (self-hosted journal)" });
  const williamsburg = (url: URL) =>
    url.searchParams.get("lat") === "40.714"
      ? {
          body: { address: { neighbourhood: "Williamsburg", city: "New York", state: "New York" } },
        }
      : { body: { address: { city: "London", state: "England" } } };

  it("sends nothing when it is switched off", async () => {
    const { db, state } = database(false);
    expect(await refinePlaces(db, net().made, options())).toEqual({ asked: 0, refined: 0 });
    expect(seen).toEqual([]);
    expect(state.refined).toEqual([]);
  });

  it("asks once per spot, a second apart, with rounded coordinates and a name for itself", async () => {
    answer = williamsburg;
    const { db, state } = database(true);
    const { made, waits } = net();
    expect(await refinePlaces(db, made, options())).toEqual({ asked: 2, refined: 2 });
    // Two places 8 m apart are one question; coordinates go to three decimal places.
    expect(
      seen.map((r) => [
        r.url.pathname,
        r.url.searchParams.get("lat"),
        r.url.searchParams.get("lon"),
      ]),
    ).toEqual([
      ["/geocoder/reverse", "40.714", "-73.961"],
      ["/geocoder/reverse", "51.507", "-0.128"],
    ]);
    expect(seen.every((r) => r.agent === "Feed/test (self-hosted journal)")).toBe(true);
    // Nothing of a thought is in what was sent: only the coordinates and how to answer.
    expect([...new Set(seen.flatMap((r) => [...r.url.searchParams.keys()]))].sort()).toEqual([
      "addressdetails",
      "format",
      "lat",
      "lon",
      "zoom",
    ]);
    expect(waits).toEqual([GEOCODER_GAP_MS]);
    expect(GEOCODER_GAP_MS).toBeGreaterThanOrEqual(1000);
    expect(state.refined).toEqual([
      ["a", "Williamsburg, New York"],
      ["b", "Williamsburg, New York"],
    ]);
    // A place the geocoder has nothing smaller for keeps the device's name, and is not asked about again.
    expect(state.kept).toEqual(["c"]);

    // Run again: nothing is left to ask.
    seen.length = 0;
    expect(await refinePlaces(db, made, options())).toEqual({ asked: 0, refined: 0 });
    expect(seen).toEqual([]);
  });

  it("stops for this run when the geocoder is busy or away, and changes nothing", async () => {
    answer = () => ({ status: 429, body: {} });
    const { db, state } = database(true);
    expect(await refinePlaces(db, net().made, options())).toEqual({ asked: 1, refined: 0 });
    expect(seen).toHaveLength(1);
    expect([state.refined, state.kept]).toEqual([[], []]);
    const away: Net = { ...net().made, fetch: () => Promise.reject(new Error("no network")) };
    expect(await refinePlaces(db, away, options())).toEqual({ asked: 1, refined: 0 });
  });

  it("names a spot by its smallest named part and its town", () => {
    expect(nameFromAddress({ suburb: "Shibuya", city: "Tokyo" })).toBe("Shibuya, Tokyo");
    expect(nameFromAddress({ hamlet: "Lower Slaughter", county: "Gloucestershire" })).toBe(
      "Lower Slaughter, Gloucestershire",
    );
    expect(nameFromAddress({ neighbourhood: "Centro", city: "Centro" })).toBe("Centro");
    // Only a town: no better than what the device had.
    expect(nameFromAddress({ city: "London" })).toBeNull();
    expect(nameFromAddress(undefined)).toBeNull();
  });
});

describe("weather", () => {
  const hours = (code: number | null, temp: number | null, wind = 5) => ({
    hourly: {
      time: [],
      weather_code: Array(24).fill(code),
      temperature_2m: Array(24).fill(temp),
      wind_speed_10m: Array(24).fill(wind),
    },
  });
  const database = (on: boolean, thoughts: ThoughtToWeather[]) => {
    const set = new Map<string, ThoughtWeather>();
    const db: WeatherDb = {
      settings: async () => ({ place_refine: false, weather: on }),
      withoutWeather: async () => thoughts.filter((t) => !set.has(t.id)),
      setWeather: async (id, weather) => void set.set(id, weather),
    };
    return { db, set };
  };
  const options = () => ({ forecastUrl: `${base}/forecast`, archiveUrl: `${base}/archive` });
  const thoughts: ThoughtToWeather[] = [
    { id: "today", lat: 40.67823, lng: -73.94421, written_at: "2026-05-10T09:30:00Z" },
    { id: "today-too", lat: 40.7128, lng: -73.9401, written_at: "2026-05-10T10:10:00Z" },
    { id: "last-year", lat: 51.50741, lng: -0.12779, written_at: "2025-11-02T18:45:00Z" },
  ];

  it("sends nothing when it is switched off", async () => {
    const { db, set } = database(false, thoughts);
    expect(await fillWeather(db, net().made, options())).toEqual({ asked: 0, filled: 0 });
    expect(seen).toEqual([]);
    expect(set.size).toBe(0);
  });

  it("asks the forecast for the last week and the archive for the rest, to a tenth of a degree", async () => {
    answer = (url) =>
      url.pathname === "/forecast" ? { body: hours(61, 14.26) } : { body: hours(3, 8.04) };
    const { db, set } = database(true, thoughts);
    const { made, waits } = net();
    expect(await fillWeather(db, made, options())).toEqual({ asked: 2, filled: 3 });
    // Two thoughts of one day, a few kilometres apart, are one question.
    expect(
      seen.map((r) => [
        r.url.pathname,
        r.url.searchParams.get("latitude"),
        r.url.searchParams.get("longitude"),
        r.url.searchParams.get("start_date"),
        r.url.searchParams.get("end_date"),
      ]),
    ).toEqual([
      ["/forecast", "40.7", "-73.9", "2026-05-10", "2026-05-10"],
      ["/archive", "51.5", "-0.1", "2025-11-02", "2025-11-02"],
    ]);
    // Coordinates and a date, and nothing else about a thought.
    expect([...new Set(seen.flatMap((r) => [...r.url.searchParams.keys()]))].sort()).toEqual([
      "end_date",
      "hourly",
      "latitude",
      "longitude",
      "start_date",
      "timezone",
    ]);
    expect(waits).toHaveLength(1);
    expect(Object.fromEntries(set)).toEqual({
      today: { kind: "rain", temp_c: 14.3 },
      "today-too": { kind: "rain", temp_c: 14.3 },
      "last-year": { kind: "cloud", temp_c: 8 },
    });
    // Run again: every thought has its weather, and nobody is asked.
    seen.length = 0;
    expect(await fillWeather(db, made, options())).toEqual({ asked: 0, filled: 0 });
    expect(seen).toEqual([]);
  });

  it("a thought the service has nothing for yet is asked about again; an old one is settled", async () => {
    answer = () => ({ body: hours(null, null) });
    const lately = [{ id: "four-days-ago", lat: 1, lng: 2, written_at: "2026-05-06T08:00:00Z" }];
    const waiting = database(true, lately);
    await fillWeather(waiting.db, net().made, options());
    expect(waiting.set.size).toBe(0);
    const settled = database(true, [thoughts[2] as ThoughtToWeather]);
    await fillWeather(settled.db, net().made, options());
    expect(Object.fromEntries(settled.set)).toEqual({ "last-year": { kind: null, temp_c: null } });
    // Told to slow down: stop, and settle nothing.
    answer = () => ({ status: 429, body: {} });
    const busy = database(true, thoughts);
    expect(await fillWeather(busy.db, net().made, options())).toEqual({ asked: 1, filled: 0 });
    expect(busy.set.size).toBe(0);
    // Unwell about one day (the archive, for a day it does not have): the others are still asked.
    seen.length = 0;
    answer = (url) =>
      url.pathname === "/archive" ? { status: 500, body: { error: true } } : { body: hours(0, 20) };
    const partly = database(true, [...thoughts].reverse());
    expect(await fillWeather(partly.db, net().made, options())).toEqual({ asked: 2, filled: 2 });
    expect(Object.keys(Object.fromEntries(partly.set)).sort()).toEqual(["today", "today-too"]);
  });

  it("reads the weather code as one of the glyphs, and writes the temperature the local way", () => {
    expect([0, 1, 2, 3, 45, 55, 65, 75, 81, 86, 96].map((code) => weatherKind(code))).toEqual([
      "clear",
      "clear",
      "cloud",
      "cloud",
      "fog",
      "rain",
      "rain",
      "snow",
      "rain",
      "snow",
      "storm",
    ]);
    expect(weatherKind(1, 55)).toBe("wind");
    expect(weatherKind(63, 55)).toBe("rain");
    expect(readWeather({ kind: "rain", temp_c: 14.3 })).toEqual({ kind: "rain", temp_c: 14.3 });
    expect(readWeather({ kind: null, temp_c: null })).toBeNull();
    expect(readWeather(null)).toBeNull();
    expect(temperature(14.3, "en-GB")).toBe("14°");
    expect(temperature(14.3, "en-US")).toBe("58°");
    expect(temperature(-0.4, "de-DE")).toBe("0°");
  });
});
