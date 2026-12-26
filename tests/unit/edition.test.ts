// What a paper and a back page are made of (spec 23): the layout of a day, the picture of its
// lead, and every number of the crossword against a count done here by hand.
import { describe, expect, it } from "vitest";
import { backPage, type ClueKind, ENOUGH } from "@feed/shared/edition/back-page";
import { fill, fitted, MOST } from "@feed/shared/edition/fill";
import { type Entry, entryOf, layOut } from "@feed/shared/edition/paper";
import { groundOf, sceneOf } from "@feed/shared/edition/scene";
import {
  clock,
  longDate,
  moonName,
  moonOn,
  skyLine,
  thoughts,
  weekdayName,
  where,
} from "@feed/shared/edition/words";
import { rng } from "@feed/shared/rng";
import { archive, generateArchive } from "@feed/shared/seed";
import { dateOfDay, dayNumber, wallTime } from "@feed/shared/time";

let made = 0;
const entry = (day: string, time: string, body: string, more: Partial<Entry> = {}): Entry => {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return {
    id: `e${String(++made).padStart(4, "0")}`,
    body,
    day,
    minutes: hour * 60 + minute,
    writtenAt: Date.parse(`${day}T${time.padStart(5, "0")}:00Z`),
    place: null,
    weather: null,
    leads: false,
    sketch: null,
    ...more,
  };
};
const day = (count: number) =>
  Array.from({ length: count }, (_, i) => entry("2026-12-23", `${8 + i}:00`, `Thought ${i}.`));

describe("a day's paper", () => {
  it("has nothing, one, two columns or the rest in brief, by how much was written", () => {
    expect(layOut([])).toEqual({ lead: null, columns: [], brief: [] });
    expect(layOut(day(1))).toMatchObject({ lead: { body: "Thought 0." }, columns: [], brief: [] });
    const two = layOut(day(2));
    expect(two.columns).toHaveLength(1);
    const seven = layOut(day(7));
    expect(seven.columns.flat()).toHaveLength(6);
    expect(seven.brief).toEqual([]);
    const twelve = layOut(day(12));
    expect(twelve.columns).toHaveLength(2);
    expect(twelve.columns.flat()).toHaveLength(6);
    expect(twelve.brief.map((each) => each.body)).toEqual(
      [4, 3, 2, 1, 0].map((i) => `Thought ${i}.`),
    );
  });

  it("is led by the newest, or by the one that was chosen; nothing is left out or said twice", () => {
    const written = day(9);
    expect(layOut(written).lead?.body).toBe("Thought 8.");
    const chosen = written.map((each, i) => ({ ...each, leads: i === 3 }));
    const { lead, columns, brief } = layOut(chosen);
    expect(lead?.body).toBe("Thought 3.");
    const all = [lead!, ...columns.flat(), ...brief].map((each) => each.id).sort();
    expect(all).toEqual(written.map((each) => each.id).sort());
    // Two chosen on two devices that had not heard of each other: the newer.
    expect(layOut(written.map((each) => ({ ...each, leads: true }))).lead?.body).toBe("Thought 8.");
  });

  it("does not depend on the order the thoughts come in", () => {
    const written = day(12);
    const dice = rng(7);
    const shuffled = [...written].sort(() => (dice.chance(0.5) ? 1 : -1));
    expect(layOut(shuffled)).toEqual(layOut(written));
  });

  it("keeps its two columns within a story of each other", () => {
    const dice = rng(3);
    for (let n = 0; n < 200; n++) {
      const written = day(7).map((each) => ({ ...each, body: "x".repeat(10 + dice.int(300)) }));
      const { columns } = layOut(written);
      const height = (column: Entry[]) =>
        column.reduce((sum, each) => sum + 60 + each.body.length, 0);
      const tallest = Math.max(...columns.flat().map((each) => 60 + each.body.length));
      expect(Math.abs(height(columns[0]!) - height(columns[1]!))).toBeLessThanOrEqual(tallest);
    }
  });

  it("reads a stored thought on the clock where it was written", () => {
    const row = {
      id: "a",
      body: "Tokyo.",
      written_at: "2026-12-23T15:30:00.000Z",
      tz: "Asia/Tokyo",
      local_date: "2026-12-24",
      place_id: "p",
      weather: { kind: "snow", temp_c: -1 },
      pinned: true,
      sketch_id: null,
    };
    expect(entryOf(row, new Map([["p", "Home"]]))).toMatchObject({
      day: "2026-12-24",
      minutes: 30,
      place: "Home",
      weather: "snow",
      leads: true,
    });
    expect(entryOf({ ...row, weather: { kind: null }, place_id: "gone" }, new Map())).toMatchObject(
      {
        place: null,
        weather: null,
      },
    );
  });
});

describe("how a page is filled", () => {
  const heights = (count: number, story = 100, lead = 0) => ({
    story: Array.from({ length: count }, () => story),
    line: Array.from({ length: count }, () => 30),
    lead,
  });
  const lengths = (filled: ReturnType<typeof fill>) => filled.columns.map((each) => each.length);

  it("puts each story where there is most room, and every one of them once", () => {
    const filled = fill(3, { ...heights(7), story: [90, 300, 40, 40, 200, 40, 40], lead: 150 }, 7);
    const all = filled.columns.flat().map((each) => each.at);
    expect([...all].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // The lead stands over the first two: the third begins.
    expect(filled.columns[2]?.[0]).toEqual({ at: 0, whole: true });
    // In a column the newer is over the older.
    for (const column of filled.columns)
      expect(column.map((each) => each.at)).toEqual(
        column.map((each) => each.at).sort((a, b) => a - b),
      );
  });
  it("gives up the words of the oldest first, and no more of them than it has to", () => {
    expect(fitted(2, heights(4), 200)).toMatchObject({ height: 200 });
    const filled = fitted(2, heights(6), 260)!;
    const whole = filled.columns.flat().filter((each) => each.whole);
    expect(whole.map((each) => each.at).sort()).toEqual([0, 1, 2, 3]);
    expect(filled.height).toBeLessThanOrEqual(260);
  });
  it("says so when not even two have room", () => {
    expect(fitted(2, heights(40), 200)).toBeUndefined();
    expect(fitted(2, heights(1), 50)).toBeUndefined();
    expect(fitted(3, heights(0), 50)).toMatchObject({ columns: [[], [], []], height: 0 });
  });
  it("measures only the newest of a very long day with all their words", () => {
    const long = { ...heights(500), story: heights(MOST).story };
    const filled = fitted(3, long, 1e6)!;
    expect(filled.columns.flat()).toHaveLength(500);
    expect(filled.columns.flat().filter((each) => each.whole)).toHaveLength(MOST);
    expect(lengths(fill(1, heights(3), 0))).toEqual([3]);
  });
});

describe("the picture", () => {
  it("is of the hour, the sky and the kind of place", () => {
    expect(
      sceneOf({ day: "2026-12-23", minutes: 22 * 60 + 52, place: "Home", weather: "storm" }),
    ).toMatchObject({ hour: 22 + 52 / 60, sky: "rain", ground: "roofs" });
    expect(sceneOf({ day: "2026-12-23", minutes: 0, place: null, weather: null })).toMatchObject({
      sky: "clear",
      ground: "roofs",
    });
  });

  it("knows a place by its name, and gives any other the same ground every time", () => {
    expect(["Work", "Train", "Bakery", "Out", "Riverside Park"].map(groundOf)).toEqual([
      "towers",
      "train",
      "shop",
      "trees",
      "trees",
    ]);
    expect(groundOf("Demachiyanagi")).toBe(groundOf("Demachiyanagi"));
  });
});

describe("the words", () => {
  it("say a time, a date and a number as a paper does", () => {
    expect([0, 59, 720, 1372].map(clock)).toEqual(["12:00 am", "12:59 am", "12:00 pm", "10:52 pm"]);
    expect(longDate("2026-12-23")).toBe("Wednesday, 23 December");
    expect(weekdayName("2028-02-29")).toBe("Tuesday");
    expect([0, 1, 5, 12, 13, 1250].map(thoughts)).toEqual([
      "No thoughts",
      "One thought",
      "Five thoughts",
      "Twelve thoughts",
      "13 thoughts",
      "1,250 thoughts",
    ]);
  });

  it("say where in the fewest words", () => {
    expect(["Home", "Train", "Out", "Bakery", "Lisbon, Portugal"].map(where)).toEqual([
      "at home",
      "on the train",
      "out",
      "at the bakery",
      "Lisbon",
    ]);
  });

  it("know the moon: full and new moons of 2026, to a day", () => {
    // From the almanac of the United States Naval Observatory, by UTC.
    for (const full of ["2026-01-03", "2026-05-31", "2026-08-28", "2026-12-24"])
      expect(Math.abs(moonOn(full) - 0.5), full).toBeLessThan(0.05);
    for (const dark of ["2026-02-17", "2026-08-12", "2026-12-09"])
      expect(Math.min(moonOn(dark), 1 - moonOn(dark)), dark).toBeLessThan(0.05);
    expect(moonName("2026-12-24")).toBe("Full moon");
    expect(skyLine("2026-12-24", "clear")).toBe("Full moon, clear skies");
    expect(skyLine("2026-12-24", null)).toBe("Full moon");
  });
});

// A year of an invented life, and every number of its back page counted again in the plainest way.
describe("the back page", () => {
  const TODAY = "2026-12-23";
  const PLACES = ["Home", "Work", "Train", "Out", null];
  const SKIES = ["clear", "cloud", "rain", "snow", null] as const;
  const year: Entry[] = generateArchive(archive("demo", TODAY))
    .filter((thought) => thought.localDate.startsWith("2026"))
    .map((thought, i) => ({
      id: thought.id,
      body: thought.body,
      day: thought.localDate,
      minutes: wallTime(thought.writtenAt, thought.tz).minutes,
      writtenAt: thought.writtenAt,
      place: PLACES[(i * 7) % 5] as string | null,
      weather: SKIES[(i * 3) % 5] ?? null,
      leads: false,
      sketch: null,
    }));
  /** The clues of enough days that each kind has been asked. */
  const asked = new Map<ClueKind, { answer: string; note: string }>();
  for (let i = 0; i < 8; i++)
    for (const { kind, answer, note } of backPage(
      2026,
      year.filter((each) => each.day <= dateOfDay(dayNumber(TODAY) - i)),
      dateOfDay(dayNumber(TODAY) - i),
    ).clues)
      if (i === 0 || !asked.has(kind)) asked.set(kind, { answer, note });

  const tally = (of: (each: Entry) => string | number | null) => {
    const counts: Record<string, number> = {};
    for (const each of year) {
      const key = of(each);
      if (key !== null) counts[key] = (counts[key] ?? 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  };

  it("has a square a day up to today, white for each day with a thought", () => {
    const { squares, written, thoughts } = backPage(2026, year, TODAY);
    expect(squares).toHaveLength(357);
    let white = 0;
    squares.forEach((square, i) => {
      const date = dateOfDay(dayNumber("2026-01-01") + i);
      const wrote = year.some((each) => each.day === date);
      expect(square, date).toBe(wrote ? "written" : "quiet");
      if (wrote) white++;
    });
    expect(written).toBe(white);
    expect(thoughts).toBe(year.length);
    expect(backPage(2024, [], TODAY).squares).toHaveLength(366);
    expect(backPage(2027, [], TODAY).squares).toHaveLength(0);
  });

  it("asks three clues, the same three on a date everywhere, and others the next day", () => {
    const kinds = (today: string) => backPage(2026, year, today).clues.map((clue) => clue.kind);
    expect(kinds(TODAY)).toHaveLength(3);
    expect(kinds(TODAY)).toEqual(
      backPage(2026, [...year].reverse(), TODAY).clues.map((clue) => clue.kind),
    );
    const next = kinds("2026-12-24");
    expect(next.some((kind) => !kinds(TODAY).includes(kind))).toBe(true);
    const week = new Set(Array.from({ length: 7 }, (_, i) => kinds(`2026-12-${17 + i}`)).flat());
    expect(week.size).toBe(8);
  });

  it("every answer and every number is what a count by hand gives", () => {
    const full = backPage(2026, year, TODAY);
    // All eight, with the whole year in each: the date only chooses, so any date of next year does.
    const clue = new Map<ClueKind, { answer: string; note: string }>();
    for (let i = 0; i < 8; i++)
      for (const each of backPage(2026, year, dateOfDay(dayNumber("2027-01-01") + i)).clues)
        clue.set(each.kind, each);
    expect(clue.size).toBe(8);
    for (const each of full.clues.filter((one) => one.kind !== "quiet"))
      expect(clue.get(each.kind)).toMatchObject({ answer: each.answer, note: each.note });

    const [weekday] = tally((each) => weekdayName(each.day));
    expect(clue.get("weekday")).toMatchObject({
      answer: weekday![0].toUpperCase(),
      note: `${weekday![1]} of ${year.length.toLocaleString("en")}`,
    });
    const [hour] = tally((each) => Math.floor(each.minutes / 60));
    const twelve = ((Number(hour![0]) + 11) % 12) + 1;
    expect(clue.get("hour")!.note).toBe(
      `${hour![1]} came after ${twelve} ${Number(hour![0]) < 12 ? "am" : "pm"}`,
    );
    const [place] = tally((each) => each.place);
    expect(clue.get("place")!.note).toBe(`${place![1]} of ${year.length.toLocaleString("en")}`);
    expect(tally((each) => each.place).filter((each) => each[1] === place![1])).toContainEqual([
      expect.stringMatching(new RegExp(`^${clue.get("place")!.answer}$`, "i")),
      place![1],
    ]);
    const [month] = tally((each) =>
      new Date(`${each.day}T12:00Z`).toLocaleDateString("en", { month: "long", timeZone: "UTC" }),
    );
    expect(clue.get("month")).toMatchObject({
      answer: month![0].toUpperCase(),
      note: `${month![1]} thoughts`,
    });
    const [sky] = tally((each) => each.weather);
    expect(clue.get("sky")!.note).toBe(`${sky![1]} of ${year.length.toLocaleString("en")}`);

    const word = clue.get("word")!;
    const holds = year.filter((each) =>
      each.body
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .includes(word.answer.toLowerCase()),
    );
    expect(word.note).toBe(`in ${holds.length} thoughts`);

    const placed = year.filter((each) => each.place);
    const longest = placed.reduce((a, b) => (b.body.length > a.body.length ? b : a));
    expect(clue.get("longest")!.note).toBe(`${longest.body.trim().split(/\s+/).length} words`);

    // The longest run of days with nothing in them between two days with something.
    let [run, most] = [0, 0];
    const days = new Set(year.map((each) => each.day));
    const sorted = [...days].sort();
    for (let n = dayNumber(sorted[0]!); n <= dayNumber(sorted.at(-1)!); n++) {
      run = days.has(dateOfDay(n)) ? 0 : run + 1;
      most = Math.max(most, run);
    }
    const words = ["ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE"];
    if (most < 10) expect(clue.get("quiet")!.answer).toBe(words[most]);
    expect(clue.get("quiet")!.note).toMatch(/^days, in [A-Z]/);
  });

  it("has no clues before there are ten thoughts, and squares all the same", () => {
    const few = year.slice(0, ENOUGH - 1);
    expect(backPage(2026, few, TODAY)).toMatchObject({ thoughts: 9, clues: [] });
    expect(backPage(2026, year.slice(0, ENOUGH), TODAY).clues.length).toBeGreaterThan(0);
  });

  it("no answer is longer than a row of boxes on a phone", () => {
    for (const [, { answer }] of asked) expect([...answer].length).toBeLessThanOrEqual(13);
    const abroad = year.map((each) => ({ ...each, place: "Llanfairpwllgwyngyll, Wales" }));
    for (let i = 0; i < 8; i++)
      for (const { answer } of backPage(2026, abroad, dateOfDay(dayNumber("2027-01-01") + i)).clues)
        expect([...answer].length).toBeLessThanOrEqual(13);
  });
});
