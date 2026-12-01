// The sketch generator: a small drawing composed from the ornaments, for the invented sketches
// of the demo archive. The same seed always gives the same drawing.
import { rng } from "@feed/shared/rng";
import { ORNAMENTS } from "./ornaments.ts";

/** Motifs that read as a drawing of something, not as a mark in a margin. */
const SUBJECTS = ORNAMENTS.filter(
  (name) =>
    !/arrow|underline|squiggle|zigzag|bracket|circled|check|cross|tally|dots|hatch|question|ring|swirl|loops|flourish|asterisk|asterism/.test(
      name,
    ),
);

export interface ScenePart {
  ornament: string;
  /** Position and size in a box 300 wide and 200 tall. */
  x: number;
  y: number;
  size: number;
  /** Which of the sketch inks it is drawn in: 0 to 4. */
  ink: number;
  seed: number;
}

/** A drawing of two to four things, the first one large. */
export function scene(seed: number): ScenePart[] {
  const r = rng(seed);
  const count = 2 + r.int(3);
  const parts: ScenePart[] = [];
  for (let i = 0; i < count; i++) {
    const size = i === 0 ? 120 + r.int(40) : 44 + r.int(40);
    parts.push({
      ornament: r.pick(SUBJECTS),
      x: i === 0 ? 20 + r.int(60) : 150 + r.int(150 - size) + (i % 2 ? 0 : -20),
      y: i === 0 ? 20 + r.int(40) : 10 + r.int(190 - size),
      size,
      ink: i === 0 ? 1 : r.int(5),
      seed: seed + i * 977,
    });
  }
  return parts;
}
