// The rows of the feed, newest first: days that have thoughts, and between them the rule of a
// new month, the title page of a year, and a mark where more than a week was quiet.
import { dateOfDay } from "@feed/shared/time";
import { roughDayHeight, SIZES } from "./layout.ts";

export const DAY = 0;
export const MONTH = 1;
export const GAP = 2;
export const YEAR = 3;

/** The rows as parallel arrays, so that they cross from the worker without being copied. */
export interface Rows {
  kinds: Uint8Array;
  /** A day's number; a month as year × 12 + month; a gap's length in days; a year. */
  values: Int32Array;
  /** How many thoughts a day row holds. */
  counts: Uint16Array;
  heights: Float32Array;
}

/** Builds the rows for the days from `end` back to `start`, given how many thoughts each has. */
export function buildRows(start: number, end: number, count: (day: number) => number): Rows {
  const kinds: number[] = [];
  const values: number[] = [];
  const counts: number[] = [];
  const heights: number[] = [];
  const push = (kind: number, value: number, n: number, height: number) => {
    kinds.push(kind);
    values.push(value);
    counts.push(n);
    heights.push(height);
  };
  let before: number | undefined;
  for (let day = end; day >= start; day--) {
    const n = count(day);
    if (n === 0) continue;
    if (before !== undefined) {
      const [was, now] = [dateOfDay(before), dateOfDay(day)];
      // Going back in time, a year's title page comes after its first day.
      if (was.slice(0, 4) !== now.slice(0, 4))
        push(YEAR, Number(was.slice(0, 4)), 0, SIZES.yearTitle);
      if (was.slice(0, 7) !== now.slice(0, 7)) {
        push(MONTH, Number(now.slice(0, 4)) * 12 + Number(now.slice(5, 7)) - 1, 0, SIZES.month);
      }
      if (before - day - 1 > 7) push(GAP, before - day - 1, 0, SIZES.gap);
    }
    push(DAY, day, n, roughDayHeight(n));
    before = day;
  }
  return {
    kinds: Uint8Array.from(kinds),
    values: Int32Array.from(values),
    counts: Uint16Array.from(counts),
    heights: Float32Array.from(heights),
  };
}

/** Where each row starts, and after the last one, where the feed ends. */
export function offsetsOf(heights: Float32Array): Float64Array {
  const offsets = new Float64Array(heights.length + 1);
  for (let i = 0; i < heights.length; i++)
    offsets[i + 1] = (offsets[i] as number) + (heights[i] as number);
  return offsets;
}

/** The row that holds a distance down the feed. */
export function rowAt(offsets: Float64Array, y: number): number {
  let low = 0;
  let high = offsets.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((offsets[mid] as number) <= y) low = mid;
    else high = mid - 1;
  }
  return Math.max(0, low);
}

/** The day row for a day number, or the nearest day row to it that has thoughts. */
export function rowOfDay(rows: Rows, day: number): number {
  let best = -1;
  let distance = Infinity;
  // Days run newest first, so a binary search over the day rows would do; the feed has a few
  // thousand rows and this runs once per jump.
  for (let i = 0; i < rows.kinds.length; i++) {
    if (rows.kinds[i] !== DAY) continue;
    const d = Math.abs((rows.values[i] as number) - day);
    if (d < distance) [best, distance] = [i, d];
    else if ((rows.values[i] as number) < day) break;
  }
  return best;
}
