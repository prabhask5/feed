// The constellation on the device (spec 14): from the sheet the server laid out (every
// thought a point), the gatherings of points, and the words that set each gathering apart.
// All of it is worked out from what the device holds; none of it asks the server.
import { countsAsWord } from "./almanac.ts";
import { rng } from "./rng.ts";
import { stopWordsOf } from "./stopwords.ts";
import { tokens } from "./search/fold.ts";

/** The bytes of one thought in the sheet's file: id (16), x and y (int16), day from 1970 (uint16). */
export const MAP_ROW = 22;

/** The sheet as a device holds it: one entry for each thought, in the order of their ids. */
export interface Sheet {
  count: number;
  /** 16 bytes for each thought. */
  ids: Uint8Array;
  /** From -1 to 1. */
  xs: Float32Array;
  ys: Float32Array;
  /** Days from 1970-01-01, on the thought's own calendar. */
  days: Uint16Array;
}

/** Reads the sheet's file. Bytes past the last whole thought are left. */
export function readSheet(bytes: Uint8Array): Sheet {
  const count = Math.floor(bytes.length / MAP_ROW);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sheet: Sheet = {
    count,
    ids: new Uint8Array(count * 16),
    xs: new Float32Array(count),
    ys: new Float32Array(count),
    days: new Uint16Array(count),
  };
  for (let i = 0; i < count; i++) {
    const at = i * MAP_ROW;
    sheet.ids.set(bytes.subarray(at, at + 16), i * 16);
    sheet.xs[i] = view.getInt16(at + 16, true) / 32767;
    sheet.ys[i] = view.getInt16(at + 18, true) / 32767;
    sheet.days[i] = view.getUint16(at + 20, true);
  }
  return sheet;
}

/** The id of the thought at an entry of the sheet. */
export function sheetId(sheet: Sheet, i: number): string {
  let hex = "";
  for (let b = 0; b < 16; b++)
    hex += (sheet.ids[i * 16 + b] as number).toString(16).padStart(2, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The year a day of the sheet is in. */
export const yearOfDay = (day: number): number =>
  new Date(Date.UTC(1970, 0, 1) + day * 86_400_000).getUTCFullYear();

export interface Gathering {
  x: number;
  y: number;
  /** How far most of its thoughts are from its middle. */
  r: number;
  count: number;
}

/**
 * The gatherings of a sheet: k-means on a sample of the points, the same each time for the
 * same sheet. Each point is then of the gathering whose middle it is nearest; `of` says which.
 */
export function gatherings(sheet: Sheet, seed = 14): { found: Gathering[]; of: Uint8Array } {
  const n = sheet.count;
  const of = new Uint8Array(n);
  if (n === 0) return { found: [], of };
  const k = Math.max(1, Math.min(12, Math.round(Math.sqrt(n) / 6), n));
  const r = rng(seed);
  // A sample, evenly through the sheet.
  const step = Math.max(1, Math.floor(n / 4000));
  const sample: number[] = [];
  for (let i = 0; i < n; i += step) sample.push(i);
  const [cx, cy] = [new Float64Array(k), new Float64Array(k)];
  // The first middles: points far from each other (k-means++), so that no two begin as one.
  const first = sample[r.int(sample.length)] as number;
  [cx[0], cy[0]] = [sheet.xs[first] as number, sheet.ys[first] as number];
  const far = new Float64Array(sample.length).fill(Infinity);
  for (let c = 1; c < k; c++) {
    let total = 0;
    sample.forEach((i, s) => {
      const d =
        ((sheet.xs[i] as number) - (cx[c - 1] as number)) ** 2 +
        ((sheet.ys[i] as number) - (cy[c - 1] as number)) ** 2;
      far[s] = Math.min(far[s] as number, d);
      total += far[s] as number;
    });
    let pick = r.next() * total;
    let chosen = sample.length - 1;
    for (let s = 0; s < sample.length; s++) {
      pick -= far[s] as number;
      if (pick <= 0) {
        chosen = s;
        break;
      }
    }
    [cx[c], cy[c]] = [
      sheet.xs[sample[chosen] as number] as number,
      sheet.ys[sample[chosen] as number] as number,
    ];
  }
  const nearest = (x: number, y: number): number => {
    let [best, least] = [0, Infinity];
    for (let c = 0; c < k; c++) {
      const d = (x - (cx[c] as number)) ** 2 + (y - (cy[c] as number)) ** 2;
      if (d < least) [best, least] = [c, d];
    }
    return best;
  };
  for (let round = 0; round < 12; round++) {
    const [sx, sy, sn] = [new Float64Array(k), new Float64Array(k), new Float64Array(k)];
    for (const i of sample) {
      const c = nearest(sheet.xs[i] as number, sheet.ys[i] as number);
      sx[c] = (sx[c] as number) + (sheet.xs[i] as number);
      sy[c] = (sy[c] as number) + (sheet.ys[i] as number);
      sn[c] = (sn[c] as number) + 1;
    }
    for (let c = 0; c < k; c++)
      if ((sn[c] as number) > 0)
        [cx[c], cy[c]] = [
          (sx[c] as number) / (sn[c] as number),
          (sy[c] as number) / (sn[c] as number),
        ];
  }
  const [counts, spread] = [new Float64Array(k), new Float64Array(k)];
  for (let i = 0; i < n; i++) {
    const c = nearest(sheet.xs[i] as number, sheet.ys[i] as number);
    of[i] = c;
    counts[c] = (counts[c] as number) + 1;
    spread[c] =
      (spread[c] as number) +
      ((sheet.xs[i] as number) - (cx[c] as number)) ** 2 +
      ((sheet.ys[i] as number) - (cy[c] as number)) ** 2;
  }
  // Gatherings with nothing in them are left out, and the rest numbered again in their order.
  const kept: number[] = [];
  for (let c = 0; c < k; c++) if ((counts[c] as number) > 0) kept.push(c);
  const renumber = new Uint8Array(k);
  kept.forEach((c, at) => (renumber[c] = at));
  for (let i = 0; i < n; i++) of[i] = renumber[of[i] as number] as number;
  return {
    found: kept.map((c) => ({
      x: cx[c] as number,
      y: cy[c] as number,
      // A circle that holds most of it: about one and a half times the usual distance.
      r: Math.max(0.03, Math.sqrt((spread[c] as number) / (counts[c] as number)) * 1.5),
      count: counts[c] as number,
    })),
    of,
  };
}

/**
 * The words that set each gathering apart: written often in it, and in few of the others.
 * `texts[c]` are some of the thoughts of gathering `c`. Up to `most` words for each, and no
 * word for two gatherings.
 */
export function distinctiveWords(texts: readonly (readonly string[])[], most = 2): string[][] {
  const counts = texts.map((bodies) => {
    const seen = new Map<string, number>();
    for (const body of bodies) {
      const words = tokens(body);
      const stop = stopWordsOf(words);
      // Once for a thought: a word said five times in one thought is one thought's word.
      for (const word of new Set(words))
        if (countsAsWord(word, stop)) seen.set(word, (seen.get(word) ?? 0) + 1);
    }
    return seen;
  });
  const scored = counts.map((seen, c) => {
    const size = Math.max(1, (texts[c] as readonly string[]).length);
    return [...seen]
      .filter(([, times]) => times >= 2 || size < 8)
      .map(([word, times]) => {
        let elsewhere = 0;
        counts.forEach((other, o) => {
          if (o !== c)
            elsewhere +=
              (other.get(word) ?? 0) / Math.max(1, (texts[o] as readonly string[]).length);
        });
        const share = times / size;
        // How much more of this gathering says it than of the others, weighed by how many say it.
        return { word, score: (share / (share + elsewhere + 0.01)) * Math.sqrt(times) };
      })
      .sort((a, b) => b.score - a.score || (a.word < b.word ? -1 : 1));
  });
  const taken = new Set<string>();
  const out: string[][] = texts.map(() => []);
  // The best word of each first, then the second of each, so that no gathering takes them all.
  for (let round = 0; round < most; round++)
    scored.forEach((words, c) => {
      const next = words.find(({ word }) => !taken.has(word));
      if (!next) return;
      taken.add(next.word);
      (out[c] as string[]).push(next.word);
    });
  return out;
}

/** How many thoughts of each gathering in each year: the themes over time. */
export function themes(
  sheet: Sheet,
  of: Uint8Array,
  gatheringCount: number,
): { years: number[]; counts: number[][] } {
  if (sheet.count === 0) return { years: [], counts: [] };
  let [first, last] = [Infinity, -Infinity];
  const yearOf = new Uint16Array(sheet.count);
  for (let i = 0; i < sheet.count; i++) {
    const year = yearOfDay(sheet.days[i] as number);
    yearOf[i] = year;
    [first, last] = [Math.min(first, year), Math.max(last, year)];
  }
  const years = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const counts = Array.from({ length: gatheringCount }, () => years.map(() => 0));
  for (let i = 0; i < sheet.count; i++) {
    const row = counts[of[i] as number] as number[];
    const at = (yearOf[i] as number) - first;
    row[at] = (row[at] as number) + 1;
  }
  return { years, counts };
}
