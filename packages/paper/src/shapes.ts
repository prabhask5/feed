// A small vocabulary for describing a drawing as clean geometry. The sketchy stroke turns a
// list of shapes into path data, so every picture in the app is drawn by the same hand.
import { ellipsePoints, type Point } from "./geometry.ts";
import { crossHatch, hatch, stipple } from "./fills.ts";
import { arc, curve, ellipse, line, polyline, type StrokeOptions } from "./stroke.ts";

export type Shape =
  | readonly ["line", x1: number, y1: number, x2: number, y2: number]
  | readonly ["path", points: readonly Point[], closed?: boolean]
  | readonly ["curve", points: readonly Point[], closed?: boolean]
  | readonly ["ellipse", cx: number, cy: number, rx: number, ry: number]
  | readonly ["arc", cx: number, cy: number, r: number, fromDeg: number, toDeg: number]
  | readonly ["hatch", polygon: readonly Point[], angle: number, gap: number, cross?: boolean]
  | readonly ["dots", polygon: readonly Point[], density: number];

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Path data for a list of shapes. Draw it stroked, with round caps and joins, unfilled. */
export function draw(shapes: readonly Shape[], options: StrokeOptions): string {
  return shapes
    .map((shape, i) => {
      const o = { ...options, seed: options.seed + i * 15485863 };
      switch (shape[0]) {
        case "line":
          return line([shape[1], shape[2]], [shape[3], shape[4]], o);
        case "path":
          return polyline(shape[1], o, shape[2]);
        case "curve":
          return curve(shape[1], o, shape[2]);
        case "ellipse":
          return ellipse(shape[1], shape[2], shape[3], shape[4], o);
        case "arc":
          return arc(shape[1], shape[2], shape[3], rad(shape[4]), rad(shape[5]), o);
        case "hatch":
          return (shape[4] ? crossHatch : hatch)(shape[1], {
            ...o,
            angle: shape[2],
            gap: shape[3],
          });
        case "dots":
          return stipple(shape[1], { seed: o.seed, density: shape[2] });
      }
    })
    .join("");
}

/** An ellipse as a polygon, for hatching. */
export const oval = (cx: number, cy: number, rx: number, ry: number, steps = 18): Point[] =>
  ellipsePoints(cx, cy, rx, ry, steps);

/** A point on a circle, by angle in degrees. */
export const polar = (cx: number, cy: number, r: number, deg: number): Point => [
  cx + Math.cos(rad(deg)) * r,
  cy + Math.sin(rad(deg)) * r,
];
