// Map sketching: the world's coastlines redrawn as pencil lines, and where a place falls on
// them. The projection is plain: longitude across, latitude down.
import { COAST } from "./coast.ts";
import { type Point } from "./geometry.ts";
import { curve } from "./stroke.ts";

/** The latitudes the map shows: from north of Norway to south of New Zealand. */
const NORTH = 78;
const SOUTH = -56;

/** The height of a map that is `width` wide. */
export const mapHeight = (width: number): number => (width * (NORTH - SOUTH)) / 360;

/** Where a place falls on a map `width` wide. */
export function project(lat: number, lng: number, width: number): Point {
  return [((lng + 180) / 360) * width, ((NORTH - lat) / 360) * width];
}

/** The spot a point of a map `width` wide stands for: the other way from `project`. */
export function unproject(x: number, y: number, width: number): [lat: number, lng: number] {
  return [NORTH - (y / width) * 360, (x / width) * 360 - 180];
}

/** The coastlines as path data, for a map `width` wide. Stroke it, unfilled. */
export function coastline(width: number, seed: number): string {
  return COAST.map((ring, i) => {
    const points: Point[] = [];
    for (let k = 0; k + 1 < ring.length; k += 2) {
      points.push(project(ring[k + 1] as number, ring[k] as number, width));
    }
    return curve(
      points,
      { seed: seed + i, tool: "pencil", passes: 1, roughness: width / 900 },
      true,
    );
  }).join("");
}
