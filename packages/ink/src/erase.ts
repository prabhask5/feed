// The eraser (spec 09), two ways: a stroke it touches goes whole, or only the part of each
// stroke under it goes, and what is left of a stroke either side is two strokes.
import type { Stroke } from "./model.ts";

/** Whether a point of the stroke is under an eraser of radius `r` at (x, y). The stroke's own width counts. */
const under = (stroke: Stroke, x: number, y: number, r: number) => {
  const reach = (r + stroke.size / 2) ** 2;
  return (point: Stroke["points"][number]) => (point[0] - x) ** 2 + (point[1] - y) ** 2 <= reach;
};

/** The strokes without those the eraser touches. The same list when it touches none. */
export function eraseStrokes(strokes: Stroke[], x: number, y: number, r: number): Stroke[] {
  const left = strokes.filter((stroke) => !stroke.points.some(under(stroke, x, y, r)));
  return left.length === strokes.length ? strokes : left;
}

/** The strokes with what is under the eraser rubbed out of each. The same list when nothing is under it. */
export function eraseArea(strokes: Stroke[], x: number, y: number, r: number): Stroke[] {
  let changed = false;
  const left = strokes.flatMap((stroke) => {
    const hit = under(stroke, x, y, r);
    if (!stroke.points.some(hit)) return [stroke];
    changed = true;
    // The runs of points that are not under it, each a stroke of its own.
    const pieces: Stroke[] = [];
    let run: Stroke["points"] = [];
    for (const point of stroke.points) {
      if (!hit(point)) run.push(point);
      else if (run.length) {
        pieces.push({ ...stroke, points: run });
        run = [];
      }
    }
    if (run.length) pieces.push({ ...stroke, points: run });
    return pieces;
  });
  return changed ? left : strokes;
}
