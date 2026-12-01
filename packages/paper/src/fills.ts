// Fills: ways of shading a shape with strokes. Each returns path data clipped to a polygon by
// arithmetic, so nothing needs a clip path when it is drawn.
import { rng } from "@feed/shared/rng";
import { n, type Point } from "./geometry.ts";
import { curve, line, type StrokeOptions } from "./stroke.ts";

export interface HatchOptions extends StrokeOptions {
  /** Direction of the lines, in degrees. */
  angle?: number;
  /** Distance between lines. */
  gap?: number;
}

/** The spans of parallel lines that fall inside a polygon, in drawing order. */
function spans(
  polygon: readonly Point[],
  angle: number,
  gap: number,
  seed: number,
): [Point, Point][] {
  const r = rng(seed);
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Work in a frame turned so that the lines are horizontal.
  const turned = polygon.map(([x, y]) => [x * cos + y * sin, -x * sin + y * cos] as const);
  const ys = turned.map((p) => p[1]);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const found: [Point, Point][] = [];
  for (let y = top + gap * (0.3 + r.next() * 0.4); y < bottom; y += gap * (0.85 + r.next() * 0.3)) {
    const xs: number[] = [];
    for (let i = 0; i < turned.length; i++) {
      const a = turned[i] as Point;
      const b = turned[(i + 1) % turned.length] as Point;
      if (a[1] <= y === b[1] <= y) continue;
      xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const back = (x: number): Point => [x * cos - y * sin, x * sin + y * cos];
      found.push([back(xs[i] as number), back(xs[i + 1] as number)]);
    }
  }
  return found;
}

/** Parallel pencil lines. */
export function hatch(polygon: readonly Point[], options: HatchOptions): string {
  const { angle = -45, gap = 4, ...stroke } = options;
  const shading = { passes: 1, overshoot: 0.5, roughness: 0.5, ...stroke };
  return spans(polygon, angle, gap, options.seed)
    .map(([a, b], i) => line(a, b, { ...shading, seed: options.seed + i * 7919 }))
    .join("");
}

/** Two sets of lines crossing. */
export function crossHatch(polygon: readonly Point[], options: HatchOptions): string {
  const angle = options.angle ?? -45;
  return (
    hatch(polygon, { ...options, angle }) +
    hatch(polygon, { ...options, angle: angle + 80, seed: options.seed + 104729 })
  );
}

/** One continuous back-and-forth line, as when colouring in quickly. */
export function scribble(polygon: readonly Point[], options: HatchOptions): string {
  const { angle = -30, gap = 5, ...stroke } = options;
  const turns = spans(polygon, angle, gap, options.seed).flatMap(([a, b], i) =>
    i % 2 ? [b, a] : [a, b],
  );
  return curve(turns, { passes: 1, roughness: 0.8, ...stroke });
}

/** Dots, each a zero-length line: draw the path with round line caps. */
export function stipple(
  polygon: readonly Point[],
  options: { seed: number; /** Dots per 100 square units. */ density?: number },
): string {
  const r = rng(options.seed);
  const xs = polygon.map((p) => p[0]);
  const ys = polygon.map((p) => p[1]);
  const [left, right, top, bottom] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const inside = ([x, y]: Point) => {
    let within = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i] as Point;
      const b = polygon[j] as Point;
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) {
        within = !within;
      }
    }
    return within;
  };
  const tries = Math.round(((right - left) * (bottom - top) * (options.density ?? 4)) / 100);
  let d = "";
  for (let i = 0; i < tries; i++) {
    const p: Point = [left + r.next() * (right - left), top + r.next() * (bottom - top)];
    if (inside(p)) d += `M${n(p[0])} ${n(p[1])}h0`;
  }
  return d;
}
