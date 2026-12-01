// The sketchy stroke: turns clean geometry into path data that looks drawn by hand. Each
// function is pure: the same shape, tool and seed always give the same string.
import { rng, type Rng } from "@feed/shared/rng";
import { distance, ellipsePoints, lerp, n, smooth, type Point } from "./geometry.ts";

/** How a drawing tool behaves. Widths and colours belong to whoever draws the path. */
export interface Tool {
  /** How far, in units, the hand strays from the line. */
  roughness: number;
  /** How much a long line bows, as a share of its length. */
  bowing: number;
  /** How many times the line is drawn over. */
  passes: number;
  /** How far a line runs past its end, in units. */
  overshoot: number;
}

export const TOOLS = {
  pencil: { roughness: 1.1, bowing: 0.012, passes: 2, overshoot: 1.6 },
  ink: { roughness: 0.6, bowing: 0.008, passes: 1, overshoot: 0.6 },
  marker: { roughness: 0.9, bowing: 0.01, passes: 1, overshoot: 0 },
  chalk: { roughness: 1.8, bowing: 0.016, passes: 3, overshoot: 2.2 },
} as const satisfies Record<string, Tool>;

export type ToolName = keyof typeof TOOLS;

export interface StrokeOptions extends Partial<Tool> {
  seed: number;
  tool?: ToolName;
}

function resolve(options: StrokeOptions): Tool & { r: Rng } {
  const tool = TOOLS[options.tool ?? "pencil"];
  return {
    roughness: options.roughness ?? tool.roughness,
    bowing: options.bowing ?? tool.bowing,
    passes: options.passes ?? tool.passes,
    overshoot: options.overshoot ?? tool.overshoot,
    r: rng(options.seed),
  };
}

const wobble = (r: Rng, amount: number) => (r.next() * 2 - 1) * amount;

function segment(a: Point, b: Point, t: Tool & { r: Rng }): string {
  const length = distance(a, b);
  if (length < 0.01) return "";
  const ux = (b[0] - a[0]) / length;
  const uy = (b[1] - a[1]) / length;
  // Short lines are drawn more surely than long ones.
  const stray = t.roughness * Math.min(1, 0.35 + length / 60);
  let d = "";
  for (let pass = 0; pass < t.passes; pass++) {
    const over = t.overshoot * t.r.next();
    const x0 = a[0] - ux * over + wobble(t.r, stray);
    const y0 = a[1] - uy * over + wobble(t.r, stray);
    const x1 = b[0] + ux * over + wobble(t.r, stray);
    const y1 = b[1] + uy * over + wobble(t.r, stray);
    const bow = wobble(t.r, t.bowing * length) + wobble(t.r, stray);
    const at1 = 0.3 + t.r.next() * 0.15;
    const at2 = 0.6 + t.r.next() * 0.15;
    d +=
      `M${n(x0)} ${n(y0)}C${n(lerp(x0, x1, at1) - uy * bow)} ${n(lerp(y0, y1, at1) + ux * bow)} ` +
      `${n(lerp(x0, x1, at2) - uy * bow * 0.7)} ${n(lerp(y0, y1, at2) + ux * bow * 0.7)} ${n(x1)} ${n(y1)}`;
  }
  return d;
}

/** A straight line, drawn by hand. */
export function line(a: Point, b: Point, options: StrokeOptions): string {
  return segment(a, b, resolve(options));
}

/** Straight segments through points, each drawn as its own line, as a hand draws corners. */
export function polyline(points: readonly Point[], options: StrokeOptions, closed = false): string {
  const t = resolve(options);
  let d = "";
  const last = closed ? points.length : points.length - 1;
  for (let i = 0; i < last; i++) {
    d += segment(points[i] as Point, points[(i + 1) % points.length] as Point, t);
  }
  return d;
}

export function rect(x: number, y: number, w: number, h: number, options: StrokeOptions): string {
  return polyline(
    [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ],
    options,
    true,
  );
}

/** A flowing curve through points, strayed a little at each one. */
export function curve(points: readonly Point[], options: StrokeOptions, closed = false): string {
  const t = resolve(options);
  let d = "";
  for (let pass = 0; pass < t.passes; pass++) {
    const amount = t.roughness * (pass === 0 ? 0.6 : 1);
    d += smooth(
      points.map(([x, y]) => [x + wobble(t.r, amount), y + wobble(t.r, amount)] as const),
      closed,
    );
  }
  return d;
}

/**
 * An ellipse drawn in one motion: it starts anywhere, strays a little, and runs past where it
 * began instead of meeting it exactly.
 */
export function ellipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  options: StrokeOptions,
): string {
  const t = resolve(options);
  const steps = Math.max(8, Math.min(20, Math.round((rx + ry) / 6)));
  let d = "";
  for (let pass = 0; pass < t.passes; pass++) {
    const start = t.r.next() * Math.PI * 2;
    const sweep = Math.PI * 2 * (1.02 + t.r.next() * 0.1);
    const squash = 1 + wobble(t.r, 0.03);
    const stray = t.roughness * Math.min(1, 0.3 + (rx + ry) / 80);
    const points = ellipsePoints(cx, cy, rx * squash, ry / squash, steps, start, start + sweep).map(
      ([x, y]) => [x + wobble(t.r, stray), y + wobble(t.r, stray)] as const,
    );
    d += smooth(points);
  }
  return d;
}

/** Part of a circle, from angle `from` to `to` in radians. */
export function arc(
  cx: number,
  cy: number,
  r: number,
  from: number,
  to: number,
  options: StrokeOptions,
): string {
  const steps = Math.max(3, Math.round((Math.abs(to - from) * r) / 10));
  return curve(ellipsePoints(cx, cy, r, r, steps, from, to), options);
}

export interface BrushOptions {
  seed: number;
  /** Width at full pressure. */
  width: number;
  /** Share of the stroke over which it swells from, and thins to, a point. 0 for a flat end. */
  taper?: number;
  roughness?: number;
}

/**
 * A stroke with pressure: a filled outline around a path, thin where the tool lands and
 * lifts, uneven in between. The result is filled, not stroked.
 */
export function brush(points: readonly Point[], options: BrushOptions): string {
  const { width, taper = 0.25, roughness = 0.5 } = options;
  if (points.length < 2) return "";
  const r = rng(options.seed);
  // Resample to even steps so the width can vary along the stroke.
  const path: Point[] = [points[0] as Point];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    const steps = Math.max(1, Math.round(distance(a, b) / Math.max(2, width)));
    for (let s = 1; s <= steps; s++) {
      path.push([lerp(a[0], b[0], s / steps), lerp(a[1], b[1], s / steps)]);
    }
  }
  const last = path.length - 1;
  const left: Point[] = [];
  const right: Point[] = [];
  let pressure = 0.85 + r.next() * 0.15;
  path.forEach((p, i) => {
    const before = path[Math.max(0, i - 1)] as Point;
    const after = path[Math.min(last, i + 1)] as Point;
    const length = distance(before, after) || 1;
    const nx = -(after[1] - before[1]) / length;
    const ny = (after[0] - before[0]) / length;
    const along = i / last;
    const ends = taper > 0 ? Math.min(1, along / taper, (1 - along) / taper) : 1;
    pressure = Math.max(0.55, Math.min(1, pressure + wobble(r, 0.12)));
    const half = (width / 2) * pressure * (0.18 + 0.82 * Math.sin((ends * Math.PI) / 2));
    const stray = wobble(r, roughness * 0.4);
    left.push([p[0] + nx * (half + stray), p[1] + ny * (half + stray)]);
    right.push([p[0] - nx * (half - stray), p[1] - ny * (half - stray)]);
  });
  return smooth([...left, ...right.reverse()], true);
}
