// A sketch: an ordered list of strokes on a sheet of one of three shapes (spec 09). Every
// number in it is already at the grain it is kept at, so that a sketch read back from its
// encoding is the sketch that was encoded.

export type Aspect = "square" | "landscape" | "portrait";
export type Tool = "pencil" | "pen" | "marker";

/** The sheet's size in sketch units: 1000 along its longer side. */
export const SHEET: Record<Aspect, readonly [width: number, height: number]> = {
  square: [1000, 1000],
  landscape: [1000, 750],
  portrait: [750, 1000],
};

export const TOOLS: readonly Tool[] = ["pencil", "pen", "marker"];
/** How many inks there are (`--sketch-0` … in the tokens, each with a night value). */
export const INKS = 5;

/** A point of a stroke: where, how hard (0 to 1), and when (milliseconds since the sketch was begun). */
export type Point = readonly [x: number, y: number, pressure: number, t: number];

export interface Stroke {
  tool: Tool;
  /** Which ink, 0 to 4. */
  ink: number;
  /** The width of the tool, in sketch units. */
  size: number;
  points: Point[];
}

export interface Sketch {
  aspect: Aspect;
  strokes: Stroke[];
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * A point at the grain a sketch is kept at: a tenth of a unit, 1/255 of pressure, a whole
 * millisecond. The pad quantizes as it draws, so what is on screen is what is saved.
 */
export function quantize(x: number, y: number, pressure: number, t: number): Point {
  // (`|| 0`: a hair below zero rounds to minus zero, which is not what is read back.)
  return [
    Math.round(clamp(x, -200, 1200) * 10) / 10 || 0,
    Math.round(clamp(y, -200, 1200) * 10) / 10 || 0,
    Math.round(clamp(pressure, 0, 1) * 255) / 255,
    Math.max(0, Math.round(t)),
  ];
}

/** A stroke's size at the grain it is kept at: a tenth of a unit, from 0.1 to 200. */
export const quantizeSize = (size: number): number => Math.round(clamp(size, 0.1, 200) * 10) / 10;
