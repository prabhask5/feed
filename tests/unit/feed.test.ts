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

  it("has a row per day with thoughts, newest first, and skips empty days", () => {
    const days = kinds.flatMap((kind, i) => (kind === DAY ? [rows.values[i]] : []));
    expect(days).toEqual([...written.keys()].sort((a, b) => b - a));
    expect(rows.counts[0]).toBe(2);
  });

  it("marks a new month, a quiet gap and a year's title page between days", () => {
    expect(kinds).toEqual([DAY, DAY, MONTH, DAY, MONTH, GAP, DAY, YEAR, MONTH, DAY, DAY]);
    expect(rows.values[2]).toBe(2026 * 12 + 1);
    expect(rows.values[5]).toBe(54);
    expect(rows.values[7]).toBe(2026);
    expect(rows.heights[7]).toBe(SIZES.yearTitle);
  });

  it("finds the row at a distance, and the row of a day or its nearest", () => {
    const offsets = offsetsOf(rows.heights);
    expect(offsets[0]).toBe(0);
    expect(offsets.at(-1)).toBeCloseTo(
      [...rows.heights].reduce((a, b) => a + b, 0),
      0,
    );
    expect(rowAt(offsets, 0)).toBe(0);
    expect(rowAt(offsets, offsets[3]! + 1)).toBe(3);
    expect(rowAt(offsets, 1e12)).toBe(kinds.length - 1);
    expect(rowOfDay(rows, dayNumber("2026-02-27"))).toBe(3);
    expect(rowOfDay(rows, dayNumber("2026-02-20"))).toBe(3);
    expect(rowOfDay(rows, dayNumber("2026-01-05"))).toBe(6);
    expect(rowOfDay(rows, dayNumber("2020-01-01"))).toBe(10);
  });
});
