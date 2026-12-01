// The arithmetic of the feed (spec 07): how tall text is, what rows the feed has, and where.
import { describe, expect, it } from "vitest";
import { dayNumber } from "@feed/shared/time";
import { lineCount, SIZES, thoughtHeight } from "@web/lib/feed/layout.ts";
import {
  buildRows,
  DAY,
  GAP,
  MONTH,
  offsetsOf,
  rowAt,
  rowOfDay,
  THOUGHT,
  YEAR,
} from "@web/lib/feed/rows.ts";

describe("text height", () => {
  it("counts the lines of wrapped text", () => {
    expect(lineCount("Rain.", 300)).toBe(1);
    expect(lineCount("", 300)).toBe(1);
    expect(lineCount("one\n\nthree", 300)).toBe(3);
    const long = "The heron was back on the weir, standing like a question nobody had asked.";
    expect(lineCount(long, 2000)).toBe(1);
    expect(lineCount(long, 500)).toBe(2);
    expect(lineCount(long, 160)).toBeGreaterThan(lineCount(long, 500));
    expect(lineCount("a".repeat(400), 100)).toBeGreaterThan(20);
  });

  it("makes a thought taller for a reply, a sketch and a doodle", () => {
    const thought = { body: "Rain.", replyTo: null, sketchId: null } as Parameters<
      typeof thoughtHeight
    >[0];
    const plain = thoughtHeight(thought, 1, 353);
    expect(plain).toBeCloseTo(SIZES.line + SIZES.foot + SIZES.thoughtGap);
    expect(thoughtHeight({ ...thought, replyTo: "x" }, 1, 353) - plain).toBe(SIZES.line);
    expect(thoughtHeight({ ...thought, sketchId: "x" }, 1, 353) - plain).toBeCloseTo(SIZES.sketch);
    expect(thoughtHeight(thought, 3, 353)).toBeGreaterThan(plain);
    expect(thoughtHeight({ ...thought, body: "", sketchId: "x" }, 1, 353)).toBe(
      SIZES.sketch + SIZES.foot + SIZES.thoughtGap,
    );
  });
});

describe("rows", () => {
  const written = new Map(
    Object.entries({
      "2026-03-02": 2,
      "2026-03-01": 1,
      "2026-02-27": 4,
      "2026-01-03": 1,
      "2025-12-31": 3,
      "2025-12-30": 1,
    }).map(([date, n]) => [dayNumber(date), n]),
  );
  const rows = buildRows(
    dayNumber("2025-12-01"),
    dayNumber("2026-03-31"),
    (day) => written.get(day) ?? 0,
  );
  const kinds = [...rows.kinds];

  it("has a heading per day with thoughts, newest first, then a row for each thought", () => {
    const days = kinds.flatMap((kind, i) => (kind === DAY ? [rows.values[i]] : []));
    expect(days).toEqual([...written.keys()].sort((a, b) => b - a));
    expect(kinds.slice(0, 3)).toEqual([DAY, THOUGHT, THOUGHT]);
    expect([...rows.counts.slice(0, 3)]).toEqual([2, 0, 1]);
    expect(rows.values[1]).toBe(rows.values[0]);
    expect(kinds.filter((kind) => kind === THOUGHT).length).toBe(12);
  });

  it("marks a new month, a quiet gap and a year's title page between days", () => {
    expect(kinds.filter((kind) => kind !== THOUGHT)).toEqual([
      DAY,
      DAY,
      MONTH,
      DAY,
      MONTH,
      GAP,
      DAY,
      YEAR,
      MONTH,
      DAY,
      DAY,
    ]);
    const at = (kind: number, nth = 0) => kinds.flatMap((k, i) => (k === kind ? [i] : []))[nth]!;
    expect(rows.values[at(MONTH)]).toBe(2026 * 12 + 1);
    expect(rows.values[at(GAP)]).toBe(54);
    expect(rows.values[at(YEAR)]).toBe(2026);
    expect(rows.heights[at(YEAR)]).toBe(SIZES.yearTitle);
  });

  it("finds the row at a distance, and the heading of a day or of its nearest", () => {
    const offsets = offsetsOf(rows.heights);
    const heading = (date: string) =>
      kinds.findIndex((kind, i) => kind === DAY && rows.values[i] === dayNumber(date));
    expect(offsets[0]).toBe(0);
    expect(offsets.at(-1)).toBeCloseTo(
      [...rows.heights].reduce((a, b) => a + b, 0),
      0,
    );
    expect(rowAt(offsets, 0)).toBe(0);
    expect(rowAt(offsets, offsets[3]! + 1)).toBe(3);
    expect(rowAt(offsets, 1e12)).toBe(kinds.length - 1);
    expect(rowOfDay(rows, dayNumber("2026-02-27"))).toBe(heading("2026-02-27"));
    expect(rowOfDay(rows, dayNumber("2026-02-20"))).toBe(heading("2026-02-27"));
    expect(rowOfDay(rows, dayNumber("2026-01-05"))).toBe(heading("2026-01-03"));
    expect(rowOfDay(rows, dayNumber("2020-01-01"))).toBe(heading("2025-12-30"));
  });
});
