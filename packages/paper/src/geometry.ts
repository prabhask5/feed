// Points, polygons and the little arithmetic the rest of the toolkit shares.

export type Point = readonly [x: number, y: number];

/** A number as it is written into path data: one decimal, no trailing zero. */
export function n(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function distance(a: Point, b: Point): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** A rectangle as a polygon, clockwise from the top left. */
export function rectangle(x: number, y: number, w: number, h: number): Point[] {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

/** Points around an ellipse, from angle `from` to `to` (radians, clockwise on screen). */
export function ellipsePoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  steps = 16,
  from = 0,
  to = Math.PI * 2,
): Point[] {
  const full = Math.abs(to - from) >= Math.PI * 2 - 1e-9;
  const count = full ? steps : steps + 1;
  return Array.from({ length: count }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return [cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry] as const;
  });
}

/** Path data for a smooth curve through points (Catmull-Rom, written as cubic Béziers). */
export function smooth(points: readonly Point[], closed = false): string {
  const count = points.length;
  if (count < 2) return "";
  const at = (i: number): Point =>
    closed
      ? (points[((i % count) + count) % count] as Point)
      : (points[Math.max(0, Math.min(count - 1, i))] as Point);
  let d = `M${n(at(0)[0])} ${n(at(0)[1])}`;
  const segments = closed ? count : count - 1;
  for (let i = 0; i < segments; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(p2[0])} ${n(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/** Points along the smooth curve through `points`: what `smooth` draws, as a polyline. */
export function spline(points: readonly Point[], perSegment = 6): Point[] {
  const count = points.length;
  if (count < 3) return [...points];
  const at = (i: number): Point => points[Math.max(0, Math.min(count - 1, i))] as Point;
  const out: Point[] = [at(0)];
  for (let i = 0; i < count - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let step = 1; step <= perSegment; step++) {
      const t = step / perSegment;
      const blend = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b +
          (c - a) * t +
          (2 * a - 5 * b + 4 * c - d) * t * t +
          (3 * b - a - 3 * c + d) * t * t * t);
      out.push([blend(p0[0], p1[0], p2[0], p3[0]), blend(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}

/** Path data for straight segments through points. */
export function straight(points: readonly Point[], closed = false): string {
  const d = points.map(([x, y], i) => `${i ? "L" : "M"}${n(x)} ${n(y)}`).join("");
  return closed ? `${d}Z` : d;
}

/** A stable 32-bit number for a string: the seed of a thing that has an id. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  }
  return h >>> 0;
}
