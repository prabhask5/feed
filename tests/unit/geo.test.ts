// Naming a spot on the device (spec 10), against the list that ships: towns, suburbs, the
// country, the sea, the poles and the antimeridian; how long a lookup takes; the file's size.
import { readFileSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { distanceKm, NEAR_KM, openPlaces, type Places } from "@feed/shared/geo";
import { fromRoot } from "../support/paths.ts";

const FILE = fromRoot("apps/web/public/geo/places.bin");
let places: Places;
beforeAll(() => {
  const raw = gunzipSync(readFileSync(FILE));
  places = openPlaces(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
  );
});

describe("the list of places", () => {
  it("is within its budget, and holds the world's towns", () => {
    const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
      bundle: { geocoderKb: number };
    };
    expect(statSync(FILE).size / 1024).toBeLessThanOrEqual(budgets.bundle.geocoderKb);
    expect(places.count).toBeGreaterThan(200_000);
  });

  it("refuses what is not a list of places", () => {
    expect(() => openPlaces(new ArrayBuffer(64))).toThrow("Not a list of places.");
  });
});

describe("the name of a spot", () => {
  const spots: [what: string, lat: number, lng: number, name: string][] = [
    // Cities, and parts of cities, by the nearest named place.
    ["a city", 51.5074, -0.1278, "London, England"],
    ["a city south of the equator", -33.8688, 151.2093, "Sydney, New South Wales"],
    ["a city in India", 17.385, 78.4867, "Hyderabad, Telangana"],
    ["a borough", 40.7831, -73.9712, "Manhattan, New York"],
    ["a neighbourhood", 40.6782, -73.9442, "Bushwick, New York"],
    ["a suburb", 37.4419, -122.143, "Palo Alto, California"],
    ["a name with marks", 64.1466, -21.9426, "Reykjavík, Capital Region"],
    // Far from a town: the region of the nearest one.
    ["the country", 42.2, -101.5, "somewhere over Nebraska"],
    ["the outback", -25, 130, "somewhere over Northern Territory"],
    // Farther still.
    ["the ocean", 30, -40, "at sea"],
    ["the far Pacific", -48.87, -123.39, "at sea"],
    ["where the equator meets Greenwich", 0, 0, "at sea"],
    // The poles: every cell of the row is looked at, and nothing is near.
    ["the North Pole", 90, 0, "at sea"],
    ["the South Pole", -90, 0, "Antarctica"],
    // High latitudes, where a degree of longitude is short.
    ["Svalbard", 78.22, 15.63, "Longyearbyen, Svalbard"],
    // Either side of the antimeridian: the nearest town is across it.
    ["the far east of Russia", 66.16, -169.8, "Uelen, Chukotka"],
  ];
  for (const [what, lat, lng, name] of spots) {
    it(`${what}: ${name}`, () => expect(places.nameAt(lat, lng)).toBe(name));
  }

  it("looks across the antimeridian for the nearest town", () => {
    // Uelen is at 169.8° W; from 179.9° E on the same latitude it is the other way round the world.
    const from = places.nearest(66.16, 179.9, 600);
    const direct = places.nearest(66.16, -169.8, 5);
    expect(direct?.name).toBe("Uelen");
    expect(from).toBeDefined();
    expect(from!.km).toBeCloseTo(distanceKm(66.16, 179.9, from!.lat, from!.lng), 6);
    // Nothing nearer exists on either side: every town within reach was measured.
    expect(places.nearest(66.16, 179.9, from!.km - 0.5)).toBeUndefined();
  });

  it("names by a town only within 25 km of it", () => {
    const town = places.nearest(42.2, -101.5, 250);
    expect(town!.km).toBeGreaterThan(NEAR_KM);
    expect(places.nearest(42.2, -101.5, NEAR_KM)).toBeUndefined();
    expect(distanceKm(51.5074, -0.1278, 48.8566, 2.3522)).toBeCloseTo(343.6, 0);
  });

  it("takes less than 2 ms, anywhere on Earth", () => {
    const spots: { lat: number; lng: number; ms: number }[] = [];
    const begun = performance.now();
    for (let lat = -90; lat <= 90; lat += 2.37) {
      for (let lng = -180; lng < 180; lng += 3.11) {
        const start = performance.now();
        places.nameAt(lat, lng);
        spots.push({ lat, lng, ms: performance.now() - start });
      }
    }
    expect((performance.now() - begun) / spots.length).toBeLessThan(0.2);
    // The slowest spots, each timed again several times and taken at its quickest: what the
    // lookup costs there, and not what else the machine was doing at that moment.
    const slowest = spots.sort((a, b) => b.ms - a.ms).slice(0, 25);
    for (const spot of slowest) {
      let quickest = Infinity;
      for (let i = 0; i < 5; i++) {
        const start = performance.now();
        places.nameAt(spot.lat, spot.lng);
        quickest = Math.min(quickest, performance.now() - start);
      }
      expect(quickest, `${spot.lat}, ${spot.lng}`).toBeLessThan(2);
    }
  });

  it("names the largest towns of a box, as a map of it would", () => {
    // About London, a degree each way: London first, and nothing from outside the box.
    const towns = places.within(51, -1, 52, 1, 8);
    expect(towns).toHaveLength(8);
    expect(towns[0]!.name).toBe("London");
    expect(towns.every((t) => t.lat >= 51 && t.lat <= 52 && t.lng >= -1 && t.lng <= 1)).toBe(true);
    expect(towns.map((t) => t.size)).toEqual([...towns.map((t) => t.size)].sort((a, b) => b - a));
    // A box across the antimeridian: Fiji's side and Tonga's.
    const pacific = places.within(-22, 176, -14, -173, 40);
    expect(pacific.some((t) => t.lng > 176)).toBe(true);
    expect(pacific.some((t) => t.lng < -173)).toBe(true);
    expect(pacific.every((t) => t.lng > 176 || t.lng < -173)).toBe(true);
    // The middle of the ocean names nothing.
    expect(places.within(-45, -130, -40, -125, 5)).toEqual([]);
  });
});
