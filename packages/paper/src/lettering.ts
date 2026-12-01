// Hand lettering for the large numerals of a year. Each digit is a few pen movements, drawn
// with pressure, so 2027 and 2072 are made of the same hand and still differ.
import { rng } from "@feed/shared/rng";
import { spline, type Point } from "./geometry.ts";
import { brush } from "./stroke.ts";

/** The pen movements of each digit, in a box 60 wide and 100 tall. */
const DIGITS: Record<string, Point[][]> = {
  "0": [
    [
      [32, 8],
      [14, 24],
      [9, 54],
      [18, 84],
      [32, 92],
      [46, 80],
      [51, 48],
      [44, 18],
      [30, 8],
    ],
  ],
  "1": [
    [
      [14, 28],
      [24, 20],
      [33, 8],
      [33, 50],
      [32, 92],
    ],
  ],
  "2": [
    [
      [10, 28],
      [18, 12],
      [34, 8],
      [48, 22],
      [42, 46],
      [24, 70],
      [9, 91],
      [30, 89],
      [53, 90],
    ],
  ],
  "3": [
    [
      [11, 16],
      [28, 8],
      [46, 20],
      [40, 40],
      [26, 47],
      [44, 56],
      [50, 74],
      [36, 91],
      [10, 82],
    ],
  ],
  "4": [
    [
      [38, 8],
      [22, 36],
      [7, 65],
      [30, 63],
      [55, 62],
    ],
    [
      [40, 30],
      [40, 62],
      [39, 93],
    ],
  ],
  "5": [
    [
      [48, 9],
      [30, 9],
      [17, 10],
      [14, 28],
      [12, 45],
      [30, 39],
      [48, 52],
      [48, 76],
      [32, 91],
      [9, 83],
    ],
  ],
  "6": [
    [
      [45, 9],
      [26, 26],
      [12, 54],
      [14, 80],
      [30, 92],
      [47, 80],
      [47, 60],
      [32, 50],
      [14, 62],
    ],
  ],
  "7": [
    [
      [9, 13],
      [30, 10],
      [52, 9],
      [40, 40],
      [27, 92],
    ],
  ],
  "8": [
    [
      [31, 48],
      [14, 36],
      [15, 16],
      [31, 8],
      [47, 18],
      [46, 36],
      [31, 48],
      [13, 62],
      [13, 82],
      [31, 92],
      [49, 82],
      [48, 62],
      [31, 48],
    ],
  ],
  "9": [
    [
      [48, 34],
      [34, 50],
      [16, 44],
      [12, 24],
      [28, 8],
      [46, 16],
      [49, 40],
      [44, 70],
      [26, 92],
    ],
  ],
};

export interface Numerals {
  /** Filled path data. */
  d: string;
  width: number;
  height: number;
}

/** A number in hand lettering, 100 units tall. */
export function numerals(
  text: string,
  options: {
    seed: number;
    /** Pen width. */ weight?: number;
    /** How loose the hand is. */ looseness?: number;
  },
): Numerals {
  const { seed, weight = 9, looseness = 1 } = options;
  const r = rng(seed);
  let d = "";
  let x = weight;
  for (const [index, char] of [...text].entries()) {
    const strokes = DIGITS[char];
    if (!strokes) throw new Error(`Only digits can be lettered, not "${char}".`);
    const lift = (r.next() - 0.5) * 6 * looseness;
    const lean = (r.next() - 0.5) * 0.09 * looseness;
    const scale = 1 + (r.next() - 0.5) * 0.08 * looseness;
    strokes.forEach((stroke, s) => {
      const placed = stroke.map(([px, py]): Point => {
        const sx = (px - 30) * scale;
        const sy = (py - 50) * scale;
        return [
          x + 30 + sx + (50 - py) * lean + (r.next() - 0.5) * 2.4 * looseness,
          weight + 50 + sy + lift + (r.next() - 0.5) * 2.4 * looseness,
        ];
      });
      d += brush(spline(placed), { seed: seed + index * 101 + s * 13, width: weight, taper: 0.12 });
    });
    x += 58 * scale + (r.next() - 0.5) * 4 * looseness;
  }
  return { d, width: x + weight, height: 100 + weight * 2 };
}
