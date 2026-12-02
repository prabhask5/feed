// The constellation on the device (spec 14): the sheet's file read back, its gatherings
// found, each given the words that set it apart, and the themes counted by year.
import { describe, expect, it } from "vitest";
import {
  distinctiveWords,
  gatherings,
  MAP_ROW,
  readSheet,
  sheetId,
  themes,
  yearOfDay,
} from "@feed/shared/constellation";
import { rng } from "@feed/shared/rng";

/** A sheet's file: three clumps of points, each in years of its own. */
function file(perClump: number) {
  const r = rng(3);
  const middles: [number, number, number][] = [
    [-0.6, -0.5, 2019],
    [0.6, -0.4, 2021],
    [0, 0.6, 2023],
  ];
  const bytes = new Uint8Array(perClump * 3 * MAP_ROW);
  const view = new DataView(bytes.buffer);
  let n = 0;
  for (let i = 0; i < perClump; i++)
    for (const [clump, [x, y, year]] of middles.entries()) {
      const at = n * MAP_ROW;
      view.setUint32(at, n);
      bytes[at + 15] = clump;
      view.setInt16(at + 16, Math.round((x + (r.next() - 0.5) * 0.2) * 32767), true);
      view.setInt16(at + 18, Math.round((y + (r.next() - 0.5) * 0.2) * 32767), true);
      view.setUint16(
        at + 20,
        Math.round((Date.UTC(year, 5, 1 + (i % 28)) - Date.UTC(1970, 0, 1)) / 86_400_000),
        true,
      );
      n++;
    }
  return bytes;
}

describe("the sheet", () => {
  it("is read back from its file: an id, a place and a day for each thought", () => {
    const bytes = new Uint8Array(MAP_ROW * 2 + 5);
    const view = new DataView(bytes.buffer);
    bytes.set([0x01, 0x8f, 0, 0, 0, 0, 0x70, 0, 0x80, 0, 0, 0, 0, 0, 0, 0x2a], 0);
    view.setInt16(16, 32767, true);
    view.setInt16(18, -16384, true);
    view.setUint16(20, 20585, true);
    const sheet = readSheet(bytes);
    expect(sheet.count).toBe(2);
    expect(sheetId(sheet, 0)).toBe("018f0000-0000-7000-8000-00000000002a");
    expect([sheet.xs[0], sheet.ys[0]]).toEqual([1, expect.closeTo(-0.5, 3)]);
    // The 20,585th day from the first of January 1970 is the 12th of May 2026.
    expect(yearOfDay(sheet.days[0]!)).toBe(2026);
    expect(readSheet(new Uint8Array()).count).toBe(0);
  });
});

describe("the gatherings", () => {
  const sheet = readSheet(file(200));
  const { found, of } = gatherings(sheet);

  it("are found where the points are thick, the same each time", () => {
    // Three clumps; k-means may split one, but never joins two.
    expect(found.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < sheet.count; i++) {
      const clump = sheet.ids[i * 16 + 15]!;
      const g = found[of[i]!]!;
      const middle = [
        [-0.6, -0.5],
        [0.6, -0.4],
        [0, 0.6],
      ][clump]!;
      expect(Math.hypot(g.x - middle[0]!, g.y - middle[1]!), `point ${i}`).toBeLessThan(0.25);
    }
    expect(found.reduce((sum, g) => sum + g.count, 0)).toBe(600);
    for (const g of found) expect(g.r).toBeLessThan(0.3);
    const again = gatherings(sheet);
    expect(again.found).toEqual(found);
    expect(Array.from(again.of)).toEqual(Array.from(of));
  });

  it("manage with one thought, and with none", () => {
    expect(gatherings(readSheet(new Uint8Array()))).toEqual({ found: [], of: new Uint8Array() });
    const one = gatherings(readSheet(file(1).subarray(0, MAP_ROW)));
    expect(one.found).toHaveLength(1);
    expect(one.found[0]!.count).toBe(1);
  });

  it("are counted by year: the themes over time", () => {
    const over = themes(sheet, of, found.length);
    expect(over.years).toEqual([2019, 2020, 2021, 2022, 2023]);
    // Each clump was written in one year, so each gathering's thoughts are all in that year.
    for (const row of over.counts) expect(row.filter((n) => n > 0)).toHaveLength(1);
    expect(over.counts.flat().reduce((sum, n) => sum + n, 0)).toBe(600);
    expect(themes(readSheet(new Uint8Array()), new Uint8Array(), 0)).toEqual({
      years: [],
      counts: [],
    });
  });
});

describe("the words that set a gathering apart", () => {
  it("are those written often in it and seldom in the others, and no word is given twice", () => {
    const words = distinctiveWords([
      [
        "The harbour was grey this morning.",
        "The ferry left the harbour late.",
        "Gulls over the harbour, and the ferry again.",
        "The morning was cold.",
      ],
      [
        "Bread in the oven this morning.",
        "The bread rose; the kitchen smelled of garlic.",
        "Garlic and butter, and more bread.",
        "The morning was cold.",
      ],
      [
        "Awake at four, the morning far off.",
        "Slept badly; awake again.",
        "Awake, counting.",
        "The morning was cold.",
      ],
    ]);
    expect(words).toEqual([
      ["harbour", "ferry"],
      ["bread", "garlic"],
      ["awake", expect.any(String)],
    ]);
    // "morning" and "cold" are everybody's, and nobody's word.
    expect(words.flat()).not.toContain("morning");
    expect(new Set(words.flat()).size).toBe(words.flat().length);
    expect(distinctiveWords([[], ["The harbour."]])).toEqual([[], ["harbour"]]);
  });
});
