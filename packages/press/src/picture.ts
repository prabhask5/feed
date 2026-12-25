// The picture of a day: dots of one ink, drawn from the hour of its lead thought, the moon and the
// weather of that night, and the kind of place it was written in. The same thought always gets
// the same picture.
import { type Ground, GROUNDS, type Scene, SKIES } from "@feed/shared/edition/scene";
import { sheetOf } from "./drawing.ts";
import { type Draw } from "./motion.ts";

export { GROUNDS, type Scene, SKIES };

type Dot = readonly [x: number, y: number, radius: number];
type Corner = readonly [x: number, y: number];
type Shape =
  /** Paper showing through: a lit window. */
  | { kind: "light"; x: number; y: number; width: number; height: number }
  | { kind: "tree"; x: number; y: number; radius: number }
  | { kind: "carriage"; x: number; y: number; width: number; height: number };

export interface Printed {
  dots: Dot[];
  flakes: Dot[];
  solids: Corner[][];
  shapes: Shape[];
}

const DAWN = 6.5;
const DUSK = 18.5;
const CLOUDS = [
  [0.2, 0.25, 0.13],
  [0.31, 0.19, 0.17],
  [0.42, 0.26, 0.12],
  [0.62, 0.4, 0.1],
  [0.7, 0.35, 0.14],
  [0.8, 0.41, 0.1],
] as const;
const CRATERS = [
  [-0.3, -0.25, 0.3],
  [0.25, 0.1, 0.22],
  [-0.05, 0.45, 0.2],
  [0.35, -0.4, 0.13],
] as const;

/** Numbers from 0 to 1 that follow from a word. */
function chance(seed: string): () => number {
  let state = 7;
  for (const letter of seed) state = (state * 31 + letter.charCodeAt(0)) | 0;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

/** How dark the sky is at each point, from 0 (paper) to 1 (ink). */
function skyOf(scene: Scene, width: number, height: number): (x: number, y: number) => number {
  const night = scene.hour < DAWN || scene.hour >= DUSK;
  const across = (scene.hour - DAWN) / 12;
  const lightX = width * (night ? 0.73 : 0.18 + 0.62 * across);
  const lightY = height * (night ? 0.39 : 0.5 - 0.22 * Math.sin(Math.PI * across));
  const radius = height * (night ? 0.25 : 0.17);
  const clouds = scene.sky === "clear" ? [] : CLOUDS;

  return (x, y) => {
    for (const [cx, cy, r] of clouds) {
      const reach = r * height * 1.5;
      if (Math.hypot(x - cx * width, (y - cy * height) * 1.25) < reach) {
        const below = y - cy * height;
        return below > reach * 0.3 ? 0.34 : below > 0 ? 0.1 : 0;
      }
    }
    const dx = (x - lightX) / radius;
    const dy = (y - lightY) / radius;
    const distance = Math.hypot(dx, dy);
    if (distance < 1) {
      if (!night) return 0;
      const edge = Math.cos(2 * Math.PI * scene.moon) * Math.sqrt(1 - dy * dy);
      const lit = scene.moon < 0.5 ? dx > edge : dx < -edge;
      if (!lit) return 0.62;
      return CRATERS.some(([cx, cy, r]) => Math.hypot(dx - cx, dy - cy) < r) ? 0.2 : 0;
    }
    if (night) {
      const dark = 0.3 + 0.5 * (1 - y / height);
      return distance < 2.7 ? dark * (0.32 + (0.68 * (distance - 1)) / 1.7) : dark;
    }
    if (distance < 1.35) return 0;
    const ray = Math.floor((Math.atan2(dy, dx) / Math.PI + 1) * 9) % 2 === 1;
    if (distance < 2.5 && ray) return 0.5 * (2.6 - distance);
    return 0.1 + 0.2 * (1 - y / height);
  };
}

/** What stands on the ground, and where light shows in it. */
function groundOf(
  ground: Ground,
  width: number,
  height: number,
  random: () => number,
): Pick<Printed, "solids" | "shapes"> {
  const solids: Corner[][] = [];
  const shapes: Shape[] = [];
  const at = (corners: readonly Corner[]) =>
    solids.push(corners.map(([x, y]) => [x * width, y * height]));
  const block = (left: number, top: number, right: number) =>
    at([
      [left, top],
      [right, top],
      [right, 1],
      [left, 1],
    ]);
  const light = (x: number, y: number, w: number, h: number) =>
    shapes.push({ kind: "light", x, y, width: w, height: h });

  if (ground === "train") {
    at([
      [0, 0.7],
      [0.2, 0.58],
      [0.45, 0.72],
      [0.72, 0.56],
      [1, 0.68],
      [1, 1],
      [0, 1],
    ]);
    for (let i = 0; i < 4; i++) {
      shapes.push({
        kind: "carriage",
        x: width * (0.1 + i * 0.2),
        y: height * 0.74,
        width: width * 0.19,
        height: height * 0.13,
      });
    }
  } else if (ground === "shop") {
    block(0, 0.84, 1);
    block(0.3, 0.45, 0.7);
    block(0.05, 0.6, 0.26);
    block(0.76, 0.54, 0.97);
    for (let i = 0; i < 5; i++)
      light(width * (0.315 + i * 0.078), height * 0.6, width * 0.039, height * 0.08);
    light(width * 0.34, height * 0.72, width * 0.14, height * 0.2);
    light(width * 0.55, height * 0.72, width * 0.1, height * 0.28);
  } else if (ground === "trees") {
    at([
      [0, 0.8],
      [0.3, 0.74],
      [0.7, 0.82],
      [1, 0.74],
      [1, 1],
      [0, 1],
    ]);
    for (let i = 0; i < 7; i++) {
      const x = width * (0.06 + i * 0.15) + random() * 14;
      const radius = height * (0.09 + random() * 0.08);
      shapes.push({ kind: "tree", x, y: height * 0.72 - radius * 0.4, radius });
    }
  } else {
    const tall = ground === "towers";
    for (let x = -8; x < width;) {
      const wide = 24 + random() * 34;
      const top = tall ? height * (0.35 + random() * 0.4) : height * 0.8 - random() * height * 0.2;
      const right = x + wide + 1;
      if (!tall && random() < 0.5) {
        solids.push([
          [x, height],
          [x, top],
          [x + wide / 2, top - 13],
          [right, top],
          [right, height],
        ]);
      } else {
        // A flat roof with a chimney on it.
        solids.push([
          [x, height],
          [x, top],
          [x + wide * 0.6, top],
          [x + wide * 0.6, top - 7],
          [x + wide * 0.8, top - 7],
          [x + wide * 0.8, top],
          [right, top],
          [right, height],
        ]);
      }
      for (let i = 0; i < (tall ? 3 : 1); i++) {
        if (random() < 0.7)
          light(x + 5 + random() * (wide - 14), top + 10 + random() * (height - top - 22), 5, 7);
      }
      x += wide;
    }
  }
  return { solids, shapes };
}

/** Everything in a picture of this size, worked out before any of it is drawn. */
export function compose(scene: Scene, width: number, height: number): Printed {
  const random = chance(scene.seed);
  const tone = skyOf(scene, width, height);
  const night = scene.hour < DAWN || scene.hour >= DUSK;
  const gap = width > 420 ? 7 : 6;
  const dots: Dot[] = [];
  for (let row = 0; (row * gap) / 2 < height; row++) {
    const y = (row * gap) / 2;
    for (let x = ((row % 2) * gap) / 2; x < width + gap; x += gap) {
      const streak =
        scene.sky === "rain" && (x + y * 0.4) % 26 < gap && (y + Math.floor(x / 26) * 17) % 44 < 26;
      const dark = streak ? (night ? 0 : 0.8) : tone(x, y);
      if (dark > 0.04) dots.push([x, y, gap * 0.5 * Math.sqrt(dark)]);
    }
  }
  const flakes: Dot[] =
    scene.sky === "snow"
      ? Array.from({ length: 46 }, () => [
          random() * width,
          random() * height * 0.9,
          1.6 + random() * 2,
        ])
      : [];
  return { dots, flakes, ...groundOf(scene.ground, width, height, random) };
}

/** Draws the picture. As it runs, the dots swell under the roller on its way down. */
export function picture(canvas: HTMLCanvasElement, scene: Scene): Draw {
  const { g, width, height, colour } = sheetOf(canvas);
  const inkColour = colour("picture");
  const paper = colour("picture-paper");
  const { dots, flakes, solids, shapes } = compose(scene, width, height);
  // Row by row: one path with thousands of dots in it takes a browser three times as long to fill.
  const rows: Dot[][] = [];
  for (const dot of dots) {
    const row = rows.at(-1);
    if (row?.[0]?.[1] === dot[1]) row.push(dot);
    else rows.push([dot]);
  }
  let before = 0;
  const round = ([x, y, radius]: Dot, share = 1) => {
    g.moveTo(x + radius * share, y);
    g.arc(x, y, radius * share, 0, Math.PI * 2);
  };

  return (progress) => {
    const front = progress * height * 1.35;
    // What the roller has left behind is there already: a drawing that runs only goes on under it.
    const from =
      progress > before && before > 0
        ? Math.max(0, Math.floor(before * height * 1.35 - height * 0.3) - 8)
        : 0;
    before = progress;
    g.save();
    g.beginPath();
    g.rect(0, from, width, height - from);
    g.clip();
    g.fillStyle = paper;
    g.fillRect(0, from, width, height - from);
    g.fillStyle = inkColour;
    for (const row of rows) {
      const y = row[0]![1];
      const inked = Math.min(1, (front - y) / (height * 0.3));
      if (inked <= 0) break;
      if (y < from - 8) continue;
      g.beginPath();
      for (const dot of row) round(dot, inked);
      g.fill();
    }

    g.beginPath();
    g.rect(0, 0, width, front - height * 0.1);
    g.clip();
    for (const corners of solids) {
      g.beginPath();
      corners.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.fill();
    }
    for (const shape of shapes) {
      if (shape.kind === "tree") {
        g.beginPath();
        round([shape.x, shape.y, shape.radius]);
        g.fill();
        g.fillRect(shape.x - 1.5, shape.y, 3, height);
        continue;
      }
      g.fillStyle = paper;
      if (shape.kind === "light") {
        g.fillRect(shape.x, shape.y, shape.width, shape.height);
      } else {
        g.fillRect(shape.x - 2, shape.y - 2, shape.width + 1, shape.height + 4);
        g.fillStyle = inkColour;
        g.fillRect(shape.x, shape.y, shape.width - 3, shape.height);
        g.fillStyle = paper;
        for (let i = 0; i < 4; i++) {
          g.fillRect(
            shape.x + 6 + i * shape.width * 0.22,
            shape.y + shape.height * 0.25,
            shape.width * 0.13,
            shape.height * 0.36,
          );
        }
      }
      g.fillStyle = inkColour;
    }
    g.fillStyle = paper;
    g.beginPath();
    for (const flake of flakes) round(flake);
    g.fill();
    g.restore();
  };
}
