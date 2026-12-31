// The two outside services as they are on a bad day (tests/fakes/outside.ts): whatever they do,
// nothing is made up, nothing is settled, and the next run gets what this one did not.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  fillWeather,
  forgetGeocoderAnswers,
  type Net,
  refinePlaces,
  type RefineDb,
  type WeatherDb,
} from "@web/lib/server/outside.ts";
import { outside } from "../fakes/outside.ts";

let world: Awaited<ReturnType<typeof outside>>;
beforeAll(async () => void (world = await outside()));
afterAll(() => world.close());

const names = new Map<string, string>();
const skies = new Map<string, unknown>();
beforeEach(() => {
  names.clear();
  skies.clear();
  world.fail("");
  forgetGeocoderAnswers();
});
const spot = { lat: 40.7142, lng: -73.9614 };
const settings = async () => ({ place_refine: true, weather: true });
const places: RefineDb = {
  settings,
  unrefined: async () => (names.has("a") ? [] : [{ id: "a", ...spot }]),
  refine: async (id, name) => void names.set(id, name),
  keep: async (id) => void names.set(id, ""),
};
const thoughts: WeatherDb = {
  settings,
  withoutWeather: async () =>
    skies.has("t") ? [] : [{ id: "t", ...spot, written_at: "2026-05-10T09:30:00Z" }],
  setWeather: async (id, weather) => void skies.set(id, weather),
};
const net: Net = { fetch, wait: async () => {}, now: () => Date.parse("2026-05-10T12:00:00Z") };
const run = async () => {
  const both = await Promise.allSettled([
    refinePlaces(places, net, { url: world.url, userAgent: "Feed/test" }),
    fillWeather(thoughts, net, {
      forecastUrl: `${world.url}/forecast`,
      archiveUrl: `${world.url}/archive`,
    }),
  ]);
  return both.map((r) => r.status);
};

describe("an outside service", () => {
  it("answers, and the same each time", async () => {
    await run();
    const first = [names.get("a"), skies.get("t")];
    expect(first[0]).toMatch(/^[A-Z][\w ]+, [A-Z]\w+$/);
    expect(first[1]).toMatchObject({ kind: expect.any(String), temp_c: expect.any(Number) });
    names.clear();
    skies.clear();
    forgetGeocoderAnswers();
    await run();
    expect([names.get("a"), skies.get("t")]).toEqual(first);
  });

  for (const how of ["busy", "broken", "half"] as const)
    it(`that is ${how} leaves everything for the next run`, async () => {
      world.fail(how);
      await run();
      expect([names.size, skies.size]).toEqual([0, 0]);
      world.fail("");
      await run();
      expect([names.size, skies.size]).toEqual([1, 1]);
    });
});
