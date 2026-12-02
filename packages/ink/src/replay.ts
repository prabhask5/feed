// Watching a sketch being drawn again (spec 09): at the pace it was drawn, or, when that
// was longer than eight seconds, sped up so that it takes eight.
import type { Sketch, Stroke } from "./model.ts";

/** The longest a replay takes, in milliseconds. */
export const REPLAY_CAP_MS = 8000;

export interface Replay {
  /** How long the replay takes, in milliseconds. */
  duration: number;
  /** How many times faster than it was drawn. 1 when it was drawn in less than the cap. */
  speed: number;
  /** The strokes as far as they had been drawn `elapsed` milliseconds into the replay. */
  at(elapsed: number): Stroke[];
}

export function replay(sketch: Sketch, cap = REPLAY_CAP_MS): Replay {
  let drawn = 0;
  for (const stroke of sketch.strokes) drawn = Math.max(drawn, stroke.points.at(-1)?.[3] ?? 0);
  // The pauses between strokes are part of the pace; only the whole is fitted to the cap.
  const speed = drawn > cap ? drawn / cap : 1;
  return {
    duration: drawn / speed,
    speed,
    at(elapsed) {
      const until = elapsed * speed;
      const shown: Stroke[] = [];
      for (const stroke of sketch.strokes) {
        const first = stroke.points[0];
        if (!first || first[3] > until) break;
        // The points are in the order they were drawn: the first not yet drawn ends the stroke.
        let n = stroke.points.length;
        if ((stroke.points[n - 1] as Stroke["points"][number])[3] > until) {
          n = stroke.points.findIndex((point) => point[3] > until);
        }
        shown.push(
          n === stroke.points.length ? stroke : { ...stroke, points: stroke.points.slice(0, n) },
        );
      }
      return shown;
    },
  };
}
