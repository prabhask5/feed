import { describe, expect, it } from "vitest";
import { archive, archiveStart, dayCount, generateArchive, generateDay } from "@feed/shared/seed";
import { KINDS, LISTS, SINGLES } from "@feed/shared/seed/corpus";
import { localDate } from "@feed/shared/time";

const END = "2026-11-30";
const small = generateArchive(archive("small", END));
const demo = generateArchive(archive("demo", END));

describe("seed archives", () => {
  it("are deterministic: the same seed and last day give the identical archive", () => {
    expect(generateArchive(archive("small", END))).toEqual(small);
    expect(generateArchive({ ...archive("small", END), seed: 8 })).not.toEqual(small);
  });

  it("small is two years and about 1,500 thoughts", () => {
    expect(small.length).toBeGreaterThan(1400);
    expect(small.length).toBeLessThan(1600);
    expect(archiveStart(archive("small", END))).toMatch(/^2024-(11-30|12-01)$/);
  });

  it("demo is ten years and about 12,000 thoughts", () => {
    expect(demo.length).toBeGreaterThan(11_400);
    expect(demo.length).toBeLessThan(12_600);
    expect(demo.at(-1)?.localDate.slice(0, 4)).toBe("2016");
    expect(demo[0]!.localDate <= END).toBe(true);
  });

  it("any one day generated alone is that day of the whole archive", () => {
    const spec = archive("demo", END);
    for (const date of ["2026-11-30", "2021-03-28", "2019-07-04", "2016-12-25"]) {
      const day = generateDay(spec, date);
      expect(day).toEqual(demo.filter((t) => t.localDate === date).reverse());
      expect(dayCount(spec, date)).toBe(day.length);
    }
    expect(generateDay(spec, "2026-12-01")).toEqual([]);
    expect(generateDay(spec, "2010-01-01")).toEqual([]);
  });

  it("the demo has three thoughts today and one yesterday, whichever date it is", () => {
    // The dice alone leave one date in twelve without a thought, and the demo's paper without a story;
    // and one of its journeys throws away the only thought of yesterday.
    const date = (i: number) => new Date(Date.UTC(2026, 11, 26 + i)).toISOString().slice(0, 10);
    for (let i = 0; i < 730; i++) {
      const spec = archive("demo", date(i));
      const [yesterday, today] = [generateDay(spec, date(i - 1)), generateDay(spec, date(i))];
      expect([yesterday.length, today.length], date(i)).toEqual([1, 3]);
      expect([...yesterday, ...today].every((thought) => thought.body.trim() !== "")).toBe(true);
      expect([dayCount(spec, date(i - 1)), dayCount(spec, date(i))]).toEqual([1, 3]);
    }
  });

  it("is ordered newest first, with unique UUIDv7 ids that sort the same way", () => {
    const ids = demo.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    for (let i = 1; i < demo.length; i++) {
      expect(demo[i - 1]!.writtenAt).toBeGreaterThanOrEqual(demo[i]!.writtenAt);
    }
    expect(parseInt(demo[0]!.id.replace(/-/g, "").slice(0, 12), 16)).toBe(demo[0]!.writtenAt);
  });

  it("puts every thought on the page of its own time zone, across clock changes", () => {
    for (const t of demo) expect(localDate(t.writtenAt, t.tz)).toBe(t.localDate);
    const zones = new Set(demo.map((t) => t.tz));
    expect(zones.has("America/Los_Angeles")).toBe(true);
    expect(zones.has("Europe/London")).toBe(true);
    expect(zones.has("Asia/Tokyo")).toBe(true);
    expect(zones.size).toBeGreaterThan(6);
  });

  it("has quiet days, busy days, places, replies to earlier thoughts and a few pins", () => {
    const perDay = new Map<string, number>();
    for (const t of demo) perDay.set(t.localDate, (perDay.get(t.localDate) ?? 0) + 1);
    expect(perDay.size).toBeLessThan(3652 * 0.95);
    expect(Math.max(...perDay.values())).toBeGreaterThanOrEqual(9);

    const placed = demo.filter((t) => t.place !== null);
    expect(placed.length / demo.length).toBeGreaterThan(0.6);
    expect(placed.length / demo.length).toBeLessThan(0.85);
    for (const t of placed) {
      expect(t.lat).not.toBeNull();
      expect(String(t.lat).split(".")[1]?.length ?? 0).toBeLessThanOrEqual(5);
    }
    for (const t of demo.filter((t) => t.place === null)) expect(t.lat).toBeNull();

    const byId = new Map(demo.map((t) => [t.id, t]));
    const replies = demo.filter((t) => t.replyTo !== null);
    expect(replies.length).toBeGreaterThan(100);
    for (const reply of replies) {
      expect(byId.get(reply.replyTo!)!.writtenAt).toBeLessThan(reply.writtenAt);
    }

    const pinned = demo.filter((t) => t.pinned).length;
    expect(pinned).toBeGreaterThan(0);
    expect(pinned).toBeLessThan(30);
  });
});

describe("the large archive", () => {
  const large = generateArchive(archive("large", END));

  it("is forty years and 200,000 thoughts, give or take two in a hundred", () => {
    expect(large.length).toBeGreaterThan(196_000);
    expect(large.length).toBeLessThan(204_000);
    expect(large.at(-1)?.localDate.slice(0, 4)).toBe("1986");
  });

  it(
    "spans several time zones and their clock changes, with places across the world",
    { timeout: 30_000 },
    () => {
      const zones = new Set(large.map((t) => t.tz));
      expect(zones.size).toBeGreaterThanOrEqual(10);
      for (const t of large.filter((_, i) => i % 97 === 0)) {
        expect(localDate(t.writtenAt, t.tz)).toBe(t.localDate);
      }
      // Written on both sides of a clock change: the same wall time, an hour apart.
      const offsets = new Set(
        large
          .filter((t, i) => i % 40 === 0 && t.tz === "Europe/London")
          .map(
            (t) =>
              new Date(t.writtenAt).getUTCHours() -
              Number(
                new Intl.DateTimeFormat("en-GB", {
                  hour: "2-digit",
                  hourCycle: "h23",
                  timeZone: t.tz,
                }).format(t.writtenAt),
              ),
          ),
      );
      expect(offsets.size).toBeGreaterThanOrEqual(2);
      let south = 90;
      let north = -90;
      for (const t of large) {
        if (t.lat === null) continue;
        south = Math.min(south, t.lat);
        north = Math.max(north, t.lat);
      }
      expect(south).toBeLessThan(0);
      expect(north).toBeGreaterThan(60);
    },
  );

  it("has a sketch on one thought in twenty, replies and edits", () => {
    const share = (n: number) => n / large.length;
    expect(share(large.filter((t) => t.sketchId).length)).toBeGreaterThan(0.045);
    expect(share(large.filter((t) => t.sketchId).length)).toBeLessThan(0.055);
    expect(large.filter((t) => t.sketchId && t.body === "").length).toBeGreaterThan(1000);
    expect(large.every((t) => t.body !== "" || t.sketchId !== null)).toBe(true);
    expect(share(large.filter((t) => t.replyTo).length)).toBeGreaterThan(0.01);
    expect(share(large.filter((t) => t.revision > 1).length)).toBeGreaterThan(0.02);
  });
});

describe("the invented corpus", () => {
  const lines = [...SINGLES, ...Object.values(LISTS).flat(), ...KINDS.map((k) => k.template)];

  it("reads like a person, not like filler: varied, and no long line worn out by repeating", () => {
    const times = new Map<string, number>();
    for (const t of demo) times.set(t.body, (times.get(t.body) ?? 0) + 1);
    expect(times.size / demo.length).toBeGreaterThan(0.6);
    for (const [body, n] of times) if (body.length > 30) expect(n, body).toBeLessThanOrEqual(12);
    expect(lines.join(" ")).not.toMatch(/lorem|ipsum/i);
  });

  it("uses each once-only thought at most once", () => {
    for (const line of SINGLES) {
      expect(demo.filter((t) => t.body === line).length, line).toBe(1);
    }
  });

  it("fills every slot of every template", () => {
    for (const t of [...small, ...demo]) {
      expect(t.body).not.toMatch(/[{}]/);
      expect(t.body.trim()).toBe(t.body);
      // Only a sketch may stand without words.
      if (t.sketchId === null) expect(t.body.length).toBeGreaterThan(0);
    }
  });

  it("keeps the copy voice: no exclamation marks, no productivity words", () => {
    for (const line of lines) {
      expect(line, line).not.toMatch(/!/);
      expect(line, line).not.toMatch(/\b(streak|goal|crush)/i);
    }
  });
});
