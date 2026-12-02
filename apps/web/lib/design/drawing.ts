// An invented sketch for the design's pages: a house under a sun, with a tree, drawn with
// every tool and every ink. It is made by arithmetic, so that it is the same everywhere.
import { quantize, quantizeSize, type Sketch, type Stroke } from "@feed/ink";

/** A stroke through some places, pressed a little harder in its middle, drawn at a hand's pace. */
function through(
  tool: Stroke["tool"],
  ink: number,
  size: number,
  places: [number, number][],
  started: number,
): Stroke {
  const points: Stroke["points"] = [];
  let t = started;
  places.forEach(([x, y], i) => {
    const next = places[i + 1];
    if (!next) return points.push(quantize(x, y, 0.5, t));
    // Twelve points along each leg, with a hand's small wander.
    for (let k = 0; k < 12; k++) {
      const f = k / 12;
      const along = (i + f) / (places.length - 1);
      const wander = Math.sin((i * 12 + k) * 1.7 + ink) * 2.2;
      points.push(
        quantize(
          x + (next[0] - x) * f + wander,
          y + (next[1] - y) * f - wander,
          0.25 + 0.6 * Math.sin(Math.PI * along),
          t,
        ),
      );
      t += 9;
    }
  });
  return { tool, ink, size: quantizeSize(size), points };
}

/** A round thing: the sun. */
function round(
  tool: Stroke["tool"],
  ink: number,
  size: number,
  cx: number,
  cy: number,
  r: number,
  started: number,
): Stroke {
  const places: [number, number][] = Array.from({ length: 13 }, (_, i) => [
    cx + Math.cos((i / 12) * Math.PI * 2) * r,
    cy + Math.sin((i / 12) * Math.PI * 2) * r,
  ]);
  return through(tool, ink, size, places, started);
}

export const DESIGN_SKETCH: Sketch = {
  aspect: "landscape",
  strokes: [
    // The ground, in graphite.
    through(
      "pencil",
      0,
      14,
      [
        [60, 640],
        [300, 628],
        [620, 646],
        [940, 632],
      ],
      0,
    ),
    // The house, in black ink: walls, roof, door.
    through(
      "pen",
      1,
      11,
      [
        [330, 632],
        [330, 420],
        [600, 420],
        [600, 634],
      ],
      900,
    ),
    through(
      "pen",
      1,
      11,
      [
        [300, 428],
        [465, 290],
        [632, 428],
      ],
      2100,
    ),
    through(
      "pen",
      1,
      8,
      [
        [440, 632],
        [440, 520],
        [500, 520],
        [500, 632],
      ],
      3000,
    ),
    // A window, in ink blue, and smoke from the chimney.
    through(
      "pen",
      2,
      7,
      [
        [530, 470],
        [575, 470],
        [575, 515],
        [530, 515],
        [530, 470],
      ],
      4200,
    ),
    through(
      "pencil",
      0,
      9,
      [
        [545, 330],
        [560, 270],
        [540, 220],
        [566, 170],
      ],
      5200,
    ),
    // The sun, in ochre marker, and its warmth in red pencil.
    round("marker", 4, 46, 800, 180, 62, 6100),
    through(
      "pencil",
      3,
      9,
      [
        [700, 180],
        [660, 178],
      ],
      7300,
    ),
    through(
      "pencil",
      3,
      9,
      [
        [735, 100],
        [705, 70],
      ],
      7500,
    ),
    through(
      "pencil",
      3,
      9,
      [
        [800, 80],
        [800, 40],
      ],
      7700,
    ),
    // A tree: a marker trunk, and leaves scribbled over it in graphite.
    through(
      "marker",
      3,
      30,
      [
        [170, 634],
        [176, 470],
      ],
      8400,
    ),
    through(
      "pencil",
      0,
      12,
      [
        [110, 470],
        [150, 380],
        [215, 360],
        [250, 440],
        [200, 500],
        [130, 492],
        [118, 430],
        [190, 410],
      ],
      9100,
    ),
  ],
};
