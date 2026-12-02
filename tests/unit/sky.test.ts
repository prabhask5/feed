// The sky over a thought (spec 10): the sun's rising and setting against published tables,
// and the seasons.
import { describe, expect, it } from "vitest";
import { afterDark, season, sunDay } from "@feed/shared/sky";

const utc = (date: string, time: string) => Date.parse(`${date}T${time}:00Z`);
/** Published times are to the minute; the equations are good to about one. */
const MINUTES = 3 * 60_000;

describe("sunrise and sunset", () => {
  // Times as almanacs publish them, here in UTC.
  const table: [
    place: string,
    lat: number,
    lng: number,
    date: string,
    rise: number,
    set: number,
  ][] = [
    [
      "London, midsummer",
      51.5074,
      -0.1278,
      "2026-06-21",
      utc("2026-06-21", "03:43"),
      utc("2026-06-21", "20:21"),
    ],
    [
      "London, midwinter",
      51.5074,
      -0.1278,
      "2026-12-21",
      utc("2026-12-21", "08:04"),
      utc("2026-12-21", "15:53"),
    ],
    [
      "New York, midwinter",
      40.7128,
      -74.006,
      "2026-12-21",
      utc("2026-12-21", "12:17"),
      utc("2026-12-21", "21:32"),
    ],
    // A place east of Greenwich: its morning is the day before, by UTC.
    [
      "Sydney, its midwinter",
      -33.8688,
      151.2093,
      "2026-06-21",
      utc("2026-06-20", "21:00"),
      utc("2026-06-21", "06:54"),
    ],
    [
      "Quito, the equinox",
      -0.1807,
      -78.4678,
      "2026-03-20",
      utc("2026-03-20", "11:18"),
      utc("2026-03-20", "23:25"),
    ],
  ];
  for (const [place, lat, lng, date, rise, set] of table) {
    it(`${place}`, () => {
      const day = sunDay(date, lat, lng);
      if (day.kind !== "day") throw new Error("the sun rose and set there");
      expect(Math.abs(day.sunrise - rise)).toBeLessThanOrEqual(MINUTES);
      expect(Math.abs(day.sunset - set)).toBeLessThanOrEqual(MINUTES);
    });
  }

  it("north of the Arctic Circle the sun does not set in June, nor rise in December", () => {
    expect(sunDay("2026-06-21", 69.6492, 18.9553)).toEqual({ kind: "up" });
    expect(sunDay("2026-12-21", 69.6492, 18.9553)).toEqual({ kind: "down" });
    expect(sunDay("2026-12-21", -77.85, 166.67)).toEqual({ kind: "up" });
  });

  it("a thought is after dark before sunrise and after sunset, and always in a polar night", () => {
    const london = [51.5074, -0.1278] as const;
    expect(afterDark(utc("2026-06-21", "12:00"), "2026-06-21", ...london)).toBe(false);
    expect(afterDark(utc("2026-06-21", "02:00"), "2026-06-21", ...london)).toBe(true);
    expect(afterDark(utc("2026-06-21", "21:30"), "2026-06-21", ...london)).toBe(true);
    expect(afterDark(utc("2026-12-21", "11:00"), "2026-12-21", 69.6492, 18.9553)).toBe(true);
    expect(afterDark(utc("2026-06-21", "23:30"), "2026-06-21", 69.6492, 18.9553)).toBe(false);
  });
});

describe("seasons", () => {
  it("go by whole months, and are turned about south of the equator", () => {
    expect(
      ["2026-01-15", "2026-03-01", "2026-06-30", "2026-09-01", "2026-12-01"].map((d) =>
        season(d, 48),
      ),
    ).toEqual(["winter", "spring", "summer", "autumn", "winter"]);
    expect(
      ["2026-01-15", "2026-04-10", "2026-07-04", "2026-10-31"].map((d) => season(d, -34)),
    ).toEqual(["summer", "autumn", "winter", "spring"]);
    // With no place, the north's.
    expect(season("2026-07-04")).toBe("summer");
  });
});
