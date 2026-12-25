// How the stories of a day fill its paper (spec 23). Each goes where there is most room, so that no
// column is left empty beside a full one. On a computer the lead stands over the first two of three
// columns, and what does not fit on the page is set as a line instead of a story, the oldest first;
// only when even that is too much does the page scroll. How high everything is, is measured by
// whoever sets the page: here it is only counted.

/** What is there to be set, in points, with the space that comes after each. */
export interface Heights {
  /** Of each story with all its words, the newest first. Those after the first `MOST` may be missing. */
  story: readonly number[];
  /** Of each as a line. */
  line: readonly number[];
  /** Of the lead, where it stands over the first two columns; 0 where it stands over all. */
  lead: number;
}
/** A story in its column: by its place in the day, and whether it has all its words. */
export interface Set {
  at: number;
  whole: boolean;
}
export interface Filled {
  columns: Set[][];
  /** Of the highest column. */
  height: number;
}

/** More than this have never fitted on a page with all their words. */
export const MOST = 40;
/** This many have all their words, however little room there is, before the page is set closer. */
const LEAST = 2;

/** Sets the day in `count` columns, the first `whole` stories with all their words. */
export function fill(count: number, heights: Heights, whole: number): Filled {
  const columns: Set[][] = Array.from({ length: count }, () => []);
  const high = columns.map((_, i) => (i < 2 ? heights.lead : 0));
  for (let at = 0; at < heights.line.length; at++) {
    const column = high.indexOf(Math.min(...high));
    columns[column]!.push({ at, whole: at < whole });
    high[column]! += (at < whole ? heights.story : heights.line)[at]!;
  }
  return { columns, height: Math.max(...high) };
}

/** As many whole stories as fit in `room`; nothing when not even two do. */
export function fitted(count: number, heights: Heights, room: number): Filled | undefined {
  const all = heights.line.length;
  for (let whole = Math.min(all, MOST); whole >= Math.min(all, LEAST); whole--) {
    const filled = fill(count, heights, whole);
    if (filled.height <= room) return filled;
  }
  return undefined;
}
