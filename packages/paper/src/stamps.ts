// Rubber stamps: the frame pressed around a date, a time or a place. The text itself is set
// in the stamp face by whoever draws the stamp; the ink texture is a baked mask.
import { rng } from "@feed/shared/rng";
import { n, type Point } from "./geometry.ts";
import { curve, ellipse, polyline, rect } from "./stroke.ts";

export const STAMP_SHAPES = ["rectangle", "circle", "ticket"] as const;
export type StampShape = (typeof STAMP_SHAPES)[number];

export interface StampPress {
  /** The frame. Stroke it in the stamp's ink. */
  frame: string;
  /** How the stamp landed: degrees of rotation, and a nudge in units. */
  turn: number;
  dx: number;
  dy: number;
  /** Which of the baked ink masks it was inked with. */
  ink: number;
}

/** A stamp `width` × `height` (a circle uses the width as its diameter). */
export function stamp(shape: StampShape, width: number, height: number, seed: number): StampPress {
  const r = rng(seed);
  const ink = { seed, tool: "ink", roughness: 0.35, passes: 1 } as const;
  let frame: string;
  if (shape === "rectangle") {
    frame =
      rect(1, 1, width - 2, height - 2, ink) +
      rect(4, 4, width - 8, height - 8, { ...ink, seed: seed + 1 });
  } else if (shape === "circle") {
    const c = width / 2;
    frame =
      ellipse(c, c, c - 1.5, c - 1.5, ink) +
      ellipse(c, c, c - 7, c - 7, { ...ink, seed: seed + 1 });
    // The wavy cancellation lines of a postmark, running off to the right.
    for (let i = 0; i < 4; i++) {
      const y = c - 12 + i * 8;
      const wave = Array.from({ length: 7 }, (_, k): Point => [
        width + 2 + k * 8,
        y + (k % 2 ? -2.5 : 2.5),
      ]);
      frame += curve(wave, { ...ink, seed: seed + 10 + i });
    }
  } else {
    const notch = Math.min(6, height / 5);
    const outline: Point[] = [
      [notch, 1],
      [width - notch, 1],
      [width - 1, notch],
      [width - 1, height - notch],
      [width - notch, height - 1],
      [notch, height - 1],
      [1, height - notch],
      [1, notch],
    ];
    // A long ticket has a stub, torn off along a line.
    frame =
      polyline(outline, ink, true) + (width > 150 ? `M${n(width - 26)} 5v${n(height - 10)}` : "");
  }
  return {
    frame,
    turn: Math.round((r.next() * 7 - 3.5) * 10) / 10,
    dx: Math.round((r.next() - 0.5) * 3),
    dy: Math.round((r.next() - 0.5) * 3),
    ink: r.int(3),
  };
}
