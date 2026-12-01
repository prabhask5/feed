// Sky sketches: the moon in its phase and the weather, drawn with the toolkit.
import { ellipsePoints, type Point } from "./geometry.ts";
import { draw, type Shape } from "./shapes.ts";
import { type ToolName } from "./stroke.ts";

const SYNODIC_MONTH = 29.530588853;
/** A new moon: 6 January 2000, 18:14 UTC. */
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);

/** The moon's phase at a moment: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
export function moonPhase(moment: number): number {
  const months = (moment - NEW_MOON) / 86_400_000 / SYNODIC_MONTH;
  return months - Math.floor(months);
}

/**
 * The moon in a 100 × 100 box, as seen from the northern hemisphere: an outline, and hatching
 * over the dark part (or, with `shade: "lit"`, over the lit part, for chalk on black paper).
 */
export function moon(
  phase: number,
  seed: number,
  options: { tool?: ToolName; shade?: "dark" | "lit" } = {},
): string {
  const [cx, cy, r] = [50, 50, 34];
  const waxing = phase < 0.5;
  const k = Math.cos(phase * Math.PI * 2);
  const shadeLit = options.shade === "lit";
  // The terminator, and the limb on the side to be shaded, from top to bottom and back.
  const angles = Array.from({ length: 13 }, (_, i) => -90 + i * 15);
  const point = (a: number, x: number): Point => [
    cx + x * r * Math.cos((a * Math.PI) / 180),
    cy + r * Math.sin((a * Math.PI) / 180),
  ];
  const terminator = angles.map((a) => point(a, waxing ? k : -k));
  const darkOnLeft = waxing;
  const limb = angles.map((a) => point(a, darkOnLeft !== shadeLit ? -1 : 1)).reverse();
  const shaded = [...terminator, ...limb];
  const area = shadeLit ? (1 - k) / 2 : (1 + k) / 2;
  const shapes: Shape[] = [["ellipse", cx, cy, r, r]];
  if (area > 0.04) shapes.push(["hatch", shaded, -50, 5]);
  if (area > 0.04 && area < 0.96) shapes.push(["curve", terminator]);
  return draw(shapes, { seed, tool: options.tool ?? "pencil" });
}

const CLOUD: Shape = [
  "curve",
  [
    [20, 56],
    [16, 44],
    [28, 38],
    [34, 26],
    [52, 24],
    [60, 34],
    [76, 36],
    [82, 50],
    [74, 57],
    [20, 56],
  ],
];
const flake = (x: number, y: number): Shape[] =>
  [0, 60, 120].map((a): Shape => {
    const dx = Math.cos((a * Math.PI) / 180) * 5;
    const dy = Math.sin((a * Math.PI) / 180) * 5;
    return ["line", x - dx, y - dy, x + dx, y + dy];
  });

const WEATHER = {
  clear: (): Shape[] => [
    ["ellipse", 50, 50, 16, 16],
    ...ellipsePoints(50, 50, 1, 1, 10).map(([x, y], i): Shape => {
      const [dx, dy] = [x - 50, y - 50];
      const far = i % 2 ? 31 : 36;
      return ["line", 50 + dx * 23, 50 + dy * 23, 50 + dx * far, 50 + dy * far];
    }),
  ],
  cloud: (): Shape[] => [CLOUD],
  rain: (): Shape[] => [
    CLOUD,
    ["line", 32, 66, 26, 82],
    ["line", 46, 66, 40, 86],
    ["line", 60, 66, 54, 82],
    ["line", 72, 64, 68, 76],
  ],
  snow: (): Shape[] => [CLOUD, ...flake(30, 74), ...flake(50, 82), ...flake(70, 72)],
  wind: (): Shape[] => [
    [
      "curve",
      [
        [12, 40],
        [50, 38],
        [70, 34],
        [72, 24],
        [62, 22],
        [60, 30],
      ],
    ],
    [
      "curve",
      [
        [18, 54],
        [60, 52],
        [84, 56],
        [86, 66],
        [76, 68],
        [74, 60],
      ],
    ],
    [
      "curve",
      [
        [12, 68],
        [34, 66],
        [52, 70],
      ],
    ],
  ],
  fog: (): Shape[] =>
    [34, 48, 62, 76].map((y, i): Shape => [
      "curve",
      [
        [14 + i * 4, y],
        [34, y - 3],
        [56, y + 3],
        [86 - i * 5, y],
      ],
    ]),
} as const;

export type Weather = keyof typeof WEATHER;
export const WEATHERS = Object.keys(WEATHER) as Weather[];

/** A weather glyph in a 100 × 100 box. */
export function weather(kind: Weather, seed: number, tool: ToolName = "pencil"): string {
  return draw(WEATHER[kind](), { seed, tool });
}
