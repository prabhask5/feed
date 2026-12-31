// The jobs that ask somebody else, against stand-ins that fail in every way the real ones can (spec 10;
// dev/stand-ins). Whatever happens, nothing is lost, the server's hour goes on, and the next one makes good.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ThoughtWeather } from "@feed/shared/weather";
import {
  fillWeather,
  forgetGeocoderAnswers,
  type Net,
  refinePlaces,
  type RefineDb,
  type WeatherDb,
} from "@web/lib/server/outside.ts";
import { type StandIns, startStandIns, WAYS } from "../../dev/stand-ins/stand-ins.ts";

let outside: StandIns;
beforeAll(async () => {
  outside = await startStandIns();
});
afterAll(() => outside.stop());
beforeEach(() => {
  outside.well();
  outside.asked.geocoder.length = outside.asked.weather.length = 0;
  forgetGeocoderAnswers();
});

const NOW = Date.parse("2026-12-31T12:00:00Z");
/** The server's own network, with less patience, and waits that are none. */
const net: Net = {
  fetch: (what, how) => fetch(what, { ...how, signal: AbortSignal.timeout(200) }),
  wait: async () => {},
  now: () => NOW,
};
const SLOW = { ms: 2_000 };

describe("closer names", () => {
  const places = [
    { id: "home", lat: 51.501, lng: -0.142 },
    { id: "work", lat: 51.522, lng: -0.108 },
    { id: "mill", lat: 55.95, lng: -3.19 },
  ];
  const database = () => {
    const named = new Map<string, string | null>();
    const db: RefineDb = {
      settings: async () => ({ place_refine: true, weather: true }),
      unrefined: async () => places.filter((each) => !named.has(each.id)),
      refine: async (id, name) => void named.set(id, name),
      keep: async (id) => void named.set(id, null),
    };
    return { named, run: () => refinePlaces(db, net, { url: outside.geocoder, userAgent: "x" }) };
  };

  it("are what the geocoder says, the same each time", async () => {
    const { named, run } = database();
    expect(await run()).toEqual({ asked: 3, refined: 3 });
    expect(named.get("home")).toMatch(/^[\w’ ]+, Port Example$/);
    const again = database();
    forgetGeocoderAnswers();
    await again.run();
    expect(again.named).toEqual(named);
  });

  it.each(WAYS)(
    "a geocoder that is %s changes nothing, and the next hour names all of them",
    async (way) => {
      const { named, run } = database();
      outside.fail("geocoder", way, SLOW);
      expect((await run()).refined).toBe(0);
      expect(named.size).toBe(0);
      outside.well();
      await run();
      expect(named.size).toBe(3);
    },
  );

  it.each(["half", "down", "wrong"] as const)(
    "one answer that is %s does not keep the places after it waiting",
    async (way) => {
      const { named, run } = database();
      outside.fail("geocoder", way, { times: 1 });
      await run();
      expect([...named.keys()]).toEqual(["work", "mill"]);
    },
  );

  it.each(["busy", "denied"] as const)(
    "a geocoder that is %s is left alone at once",
    async (way) => {
      outside.fail("geocoder", way);
      await database().run();
      expect(outside.asked.geocoder).toHaveLength(1);
    },
  );

  it("a geocoder that is down is asked three times, and not about every place there is", async () => {
    const more = Array.from({ length: 5 }, (_, i) => ({ id: `${i}`, lat: 40 + i, lng: 10 }));
    places.push(...more);
    outside.fail("geocoder", "down");
    await database().run();
    places.splice(-more.length);
    expect(outside.asked.geocoder).toHaveLength(3);
  });

  it("a place at sea has no closer name, and is not asked about again", async () => {
    const { named, run } = database();
    places.push({ id: "sea", lat: -48.876, lng: -123.393 });
    await run();
    places.pop();
    expect(named.get("sea")).toBeNull();
  });
});

describe("the weather", () => {
  const thoughts = [
    { id: "new", lat: 51.5, lng: -0.1, written_at: "2026-12-30T09:10:00Z" },
    { id: "old", lat: 51.5, lng: -0.1, written_at: "2019-05-04T21:40:00Z" },
    { id: "far", lat: 35.6, lng: 139.7, written_at: "2020-02-29T03:00:00Z" },
  ];
  const database = (all = thoughts) => {
    const known = new Map<string, ThoughtWeather>();
    const db: WeatherDb = {
      settings: async () => ({ place_refine: true, weather: true }),
      withoutWeather: async () => all.filter((each) => !known.has(each.id)),
      setWeather: async (id, weather) => void known.set(id, weather),
    };
    const at = { forecastUrl: outside.forecast, archiveUrl: outside.archive };
    return { known, run: () => fillWeather(db, net, at) };
  };

  it("is of the hour a thought was written in", async () => {
    const { known, run } = database();
    expect(await run()).toEqual({ asked: 3, filled: 3 });
    for (const each of known.values()) {
      expect(each.kind).not.toBeNull();
      expect(each.temp_c).toEqual(expect.any(Number));
    }
  });

  it.each(WAYS)(
    "a service that is %s settles nothing, and the next hour has the weather of all",
    async (way) => {
      const { known, run } = database();
      outside.fail("weather", way, SLOW);
      expect((await run()).filled).toBe(0);
      expect(known.size).toBe(0);
      outside.well();
      await run();
      expect(known.size).toBe(3);
    },
  );

  it.each(["half", "down", "wrong"] as const)(
    "one answer that is %s does not keep the other days waiting",
    async (way) => {
      const { known, run } = database();
      outside.fail("weather", way, { times: 1 });
      await run();
      expect([...known.keys()]).toEqual(["old", "far"]);
    },
  );

  it.each(["busy", "denied"] as const)(
    "a service that is %s is left alone at once",
    async (way) => {
      outside.fail("weather", way);
      await database().run();
      expect(outside.asked.weather).toHaveLength(1);
    },
  );

  it("a day before there was any record has none, and is not asked about again", async () => {
    const { known, run } = database([
      { id: "1901", lat: 51.5, lng: -0.1, written_at: "1901-03-01T09:00:00Z" },
    ]);
    await run();
    expect(known.get("1901")).toEqual({ kind: null, temp_c: null });
  });
});
