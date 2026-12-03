// The almanac's arithmetic (spec 12): a year from its thoughts, a life from its years.
import { describe, expect, it } from "vitest";
import {
  busiestDay,
  countsAsWord,
  definingWords,
  intoTheDay,
  lifeStats,
  newPlaces,
  type StatThought,
  statThought,
  yearStats,
} from "@feed/shared/almanac";
import { rng } from "@feed/shared/rng";
import { tokens } from "@feed/shared/search/fold";
import { archive, generateArchive } from "@feed/shared/seed";

const all: StatThought[] = generateArchive(archive("small", "2026-06-30")).map(statThought);
const yearOf = (t: StatThought) => Number(t.localDate.slice(0, 4));
const byYear = (list: readonly StatThought[]) => {
  const years = new Map<number, StatThought[]>();
  for (const t of list) years.set(yearOf(t), [...(years.get(yearOf(t)) ?? []), t]);
  return [...years].map(([year, thoughts]) => yearStats(year, thoughts));
};
const thought = (over: Partial<StatThought>): StatThought => ({
  id: "a",
  body: "words",
  localDate: "2026-05-03",
  minutes: 600,
  writtenAt: Date.parse("2026-05-03T10:00:00Z"),
  sketchId: null,
  place: null,
  lat: null,
  lng: null,
  ...over,
});

describe("a year", () => {
  const year = 2025;
  const thoughts = all.filter((t) => yearOf(t) === year);
  const stats = yearStats(year, thoughts);

  it("counts its thoughts, words, drawings, days, hours, weekdays and months", () => {
    expect(thoughts.length).toBeGreaterThan(300);
    expect(stats.thoughts).toBe(thoughts.length);
    expect(stats.words).toBe(thoughts.reduce((sum, t) => sum + tokens(t.body).length, 0));
    expect(stats.sketches).toEqual(
      thoughts
        .filter((t) => t.sketchId)
        .sort((a, b) => a.writtenAt - b.writtenAt)
        .map((t) => t.id),
    );
    expect(Object.values(stats.days).reduce((a, b) => a + b, 0)).toBe(thoughts.length);
    expect(Object.keys(stats.days).length).toBe(new Set(thoughts.map((t) => t.localDate)).size);
    for (const counts of [stats.hours, stats.weekdays, stats.months])
      expect(counts.reduce((a, b) => a + b, 0)).toBe(thoughts.length);
    expect(stats.hours[9]).toBe(thoughts.filter((t) => Math.floor(t.minutes / 60) === 9).length);
    expect(stats.months[0]).toBe(thoughts.filter((t) => t.localDate.slice(5, 7) === "01").length);
    // Monday first: the 6th of January 2025 was a Monday.
    expect(stats.weekdays[0]).toBe(
      thoughts.filter((t) => new Date(`${t.localDate}T00:00:00Z`).getUTCDay() === 1).length,
    );
  });

  it("knows its first and last, its earliest and latest in the day, its longest and its busiest day", () => {
    const sorted = [...thoughts].sort(
      (a, b) => a.writtenAt - b.writtenAt || (a.id < b.id ? -1 : 1),
    );
    expect([stats.first?.id, stats.last?.id]).toEqual([sorted[0]?.id, sorted.at(-1)?.id]);
    const day = [...thoughts].sort(
      (a, b) => intoTheDay(a.minutes) - intoTheDay(b.minutes) || a.writtenAt - b.writtenAt,
    );
    expect(stats.earliest?.by).toBe(intoTheDay((day[0] as StatThought).minutes));
    expect(stats.latest?.by).toBe(intoTheDay((day.at(-1) as StatThought).minutes));
    expect(stats.longest?.by).toBe(Math.max(...thoughts.map((t) => tokens(t.body).length)));
    const most = Math.max(...Object.values(stats.days));
    expect(busiestDay(stats.days)).toEqual({
      date: Object.keys(stats.days)
        .filter((d) => stats.days[d] === most)
        .sort()[0],
      count: most,
    });
  });

  it("the day turns at four in the morning: 03:59 is the latest of the night, 04:00 the earliest of the day", () => {
    const night = [
      thought({ id: "late", minutes: 3 * 60 + 59 }),
      thought({ id: "early", minutes: 4 * 60 }),
      thought({ id: "midnight", minutes: 0 }),
      thought({ id: "evening", minutes: 23 * 60 }),
    ];
    const stats = yearStats(2026, night);
    expect([stats.earliest?.id, stats.latest?.id]).toEqual(["early", "late"]);
    expect([intoTheDay(240), intoTheDay(239), intoTheDay(0)]).toEqual([0, 1439, 1200]);
  });

  it("lists its places and tags by how often, and counts the words that say something", () => {
    const named = thoughts.filter((t) => t.place);
    expect(stats.places.reduce((sum, p) => sum + p.count, 0)).toBe(named.length);
    expect(stats.places.map((p) => p.count)).toEqual(
      [...stats.places.map((p) => p.count)].sort((a, b) => b - a),
    );
    const top = stats.places[0];
    expect(top?.count).toBe(named.filter((t) => t.place === top?.name).length);
    expect(top?.first).toBe(
      named
        .filter((t) => t.place === top?.name)
        .map((t) => t.localDate)
        .sort()[0],
    );
    expect([
      countsAsWord("the"),
      countsAsWord("rain"),
      countsAsWord("ok"),
      countsAsWord("2026"),
    ]).toEqual([false, true, false, false]);
    const rain = thoughts.reduce(
      (sum, t) => sum + tokens(t.body).filter((w) => w === "rain").length,
      0,
    );
    expect(stats.wordCounts.rain ?? 0).toBe(rain);
    expect(stats.wordCounts.the).toBeUndefined();
  });

  it("an empty year is all noughts", () => {
    expect(yearStats(1999, [])).toMatchObject({
      thoughts: 0,
      words: 0,
      first: null,
      latest: null,
      places: [],
      days: {},
    });
    expect(busiestDay({})).toBeNull();
  });
});

describe("the little words left out", () => {
  const year = (bodies: string[]) =>
    yearStats(
      2026,
      bodies.map((body, i) => ({
        id: `t${i}`,
        body,
        localDate: "2026-03-01",
        minutes: 600,
        writtenAt: Date.UTC(2026, 2, 1, 10) + i,
        sketchId: null,
        place: null,
        lat: null,
        lng: null,
      })),
    ).wordCounts;

  it("are those of the language each thought is written in", () => {
    const counted = year([
      "The heron was there again, and the tide with it.",
      "La marea estaba baja y los barcos no se movían en el puerto.",
      "Il pleuvait sur le port et les bateaux ne bougeaient pas dans la brume.",
      "Der Regen war kalt, aber die Boote waren noch nicht im Hafen und wir auch nicht.",
    ]);
    expect(Object.keys(counted).sort()).toEqual(
      [
        ...["heron", "tide"],
        ...["marea", "baja", "barcos", "movian", "puerto"],
        ...["pleuvait", "port", "bateaux", "bougeaient", "brume"],
        ...["regen", "kalt", "boote", "hafen"],
      ].sort(),
    );
  });

  it("a thought stays English when another language is only a word or two of it", () => {
    // "die", "war", "man", "son", "come" and "door" are words here, though little ones elsewhere.
    const counted = year([
      "The old man did not die in the war; his son would come to the door.",
      "She said c'est la vie and went on.",
    ]);
    for (const word of ["man", "die", "war", "son", "come", "door", "vie"])
      expect(counted[word], word).toBe(1);
    expect(counted.the).toBeUndefined();
  });
});

describe("a life", () => {
  const years = byYear(all);
  const life = lifeStats(years);

  it("adds its years up", () => {
    expect(life.thoughts).toBe(all.length);
    expect(life.words).toBe(all.reduce((sum, t) => sum + tokens(t.body).length, 0));
    expect(life.sketches).toBe(all.filter((t) => t.sketchId).length);
    expect(life.activeDays).toBe(new Set(all.map((t) => t.localDate)).size);
    expect(life.years.map(([year]) => year)).toEqual([...new Set(all.map(yearOf))].sort());
    expect(life.yearsKept).toBe(Math.max(...all.map(yearOf)) - Math.min(...all.map(yearOf)) + 1);
    const sorted = [...all].sort((a, b) => a.writtenAt - b.writtenAt || (a.id < b.id ? -1 : 1));
    expect([life.first?.id, life.last?.id]).toEqual([sorted[0]?.id, sorted.at(-1)?.id]);
    expect(Object.values(life.weeks).reduce((a, b) => a + b, 0)).toBe(all.length);
    // Every week is named by its Monday.
    expect(
      Object.keys(life.weeks).every((monday) => new Date(`${monday}T00:00:00Z`).getUTCDay() === 1),
    ).toBe(true);
    expect(life.places.reduce((sum, p) => sum + p.count, 0)).toBe(
      all.filter((t) => t.place).length,
    );
    expect(life.home).toEqual(life.places[0]);
    expect(life.farthest?.km).toBeGreaterThan(100);
  });

  it("finds the longest quiet gap between two days that have something", () => {
    const stats = lifeStats(
      byYear([
        thought({ id: "1", localDate: "2025-12-30" }),
        thought({ id: "2", localDate: "2026-01-04" }),
        thought({ id: "3", localDate: "2026-01-05" }),
        thought({ id: "4", localDate: "2026-01-08" }),
      ]),
    );
    expect(stats.quiet).toEqual({ from: "2025-12-31", to: "2026-01-03", days: 4 });
    expect(lifeStats(byYear([thought({})])).quiet).toBeNull();
    expect(lifeStats([])).toMatchObject({ thoughts: 0, yearsKept: 0, home: null, first: null });
  });

  // Three hundred recounts of a life: seconds on a busy machine, and no time is asserted.
  it(
    "after any run of changes, counting only the years that changed gives what counting everything gives",
    { timeout: 30_000 },
    () => {
      const r = rng(17);
      const now = new Map(all.slice(0, 500).map((t) => [t.id, t]));
      const kept = new Map(byYear([...now.values()]).map((y) => [y.year, y]));
      for (let step = 0; step < 300; step++) {
        const pool = [...now.values()];
        const one = r.pick(pool);
        const touched = new Set([yearOf(one)]);
        const roll = r.int(4);
        if (roll === 0) now.delete(one.id);
        else if (roll === 1) now.set(one.id, { ...one, body: r.pick(pool).body });
        else if (roll === 2) {
          // Given another moment: it may leave one year for another.
          const moved = { ...one, localDate: r.pick(all).localDate, minutes: r.int(1440) };
          touched.add(yearOf(moved));
          now.set(one.id, moved);
        } else {
          const added = { ...r.pick(all), id: `new-${step}` };
          touched.add(yearOf(added));
          now.set(added.id, added);
        }
        for (const year of touched)
          kept.set(
            year,
            yearStats(
              year,
              [...now.values()].filter((t) => yearOf(t) === year),
            ),
          );
      }
      const fresh = byYear([...now.values()]);
      expect(lifeStats([...kept.values()])).toEqual(lifeStats(fresh));
      for (const year of fresh) expect(kept.get(year.year)).toEqual(year);
    },
  );
});

describe("a year's own words, and its new places", () => {
  it("are the words likelier that year than in the others", () => {
    const words = (year: number, body: string, times: number) =>
      Array.from({ length: times }, (_, i) =>
        thought({ id: `${year}-${body}-${i}`, body, localDate: `${year}-03-0${(i % 9) + 1}` }),
      );
    const years = byYear([
      ...words(2024, "garden garden rain", 10),
      ...words(2025, "harbour harbour rain", 10),
      ...words(2026, "harbour once", 2),
    ]);
    const of2025 = definingWords(
      years.find((y) => y.year === 2025)!,
      years,
    );
    expect(of2025[0]?.word).toBe("harbour");
    // A word every year says is nobody's; another year's word is not this year's.
    expect(of2025.map((w) => w.word)).not.toContain("garden");
    expect(of2025.find((w) => w.word === "rain")?.weight ?? 0).toBeLessThan(of2025[0]!.weight);
  });

  it("a place is new in the year of its first thought", () => {
    const years = byYear([
      thought({ id: "1", localDate: "2024-05-01", place: "Home" }),
      thought({ id: "2", localDate: "2025-02-01", place: "Home" }),
      thought({ id: "3", localDate: "2025-07-09", place: "Lisbon" }),
      thought({ id: "4", localDate: "2025-03-02", place: "Kyoto" }),
    ]);
    expect(
      newPlaces(
        years.find((y) => y.year === 2025)!,
        years,
      ).map((p) => p.name),
    ).toEqual(["Kyoto", "Lisbon"]);
    expect(
      newPlaces(
        years.find((y) => y.year === 2024)!,
        years,
      ).map((p) => p.name),
    ).toEqual(["Home"]);
  });
});
