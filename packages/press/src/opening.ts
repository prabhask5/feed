// How Feed opens (spec 23): a roller rules the page, the F of the icon comes up in dots and is struck
// like type, and its ink opens onto the paper that is behind it. A moment is drawn from the time alone,
// so it can be drawn anywhere: in a worker when the app starts, and in a journey of the demo.

export const OPENING_MS = 2600;
export interface OpeningColours {
  paper: string;
  ink: string;
  spot: string;
}
interface Size {
  width: number;
  height: number;
}
type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const TURN = Math.PI * 2;
const between = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const part = (ms: number, from: number, to: number) => between((ms - from) / (to - from));
const out = (t: number) => 1 - (1 - between(t)) ** 3;
const inOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const grow = (a: number, b: number, t: number) => a * (b / a) ** t;
/** The same number for the same two, every time, and no pattern in them. */
const chance = (a: number, b = 1) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** The F of the name (Grenze Gotisch), in its own units: 603 high, its stem at 150. */
const F =
  "M299 607H507L494 418H423L412 522L296 536ZM219 77 293 57 265 3Q244 1 221 -2Q198 -5 178 -8Q157 -10 142 -11Q128 -12 124 -11Q115 -8 106 0Q97 9 90 18Q84 28 82 33V530L27 550V605Q44 607 68 610Q91 612 114 614Q138 617 156 618Q173 620 178 619Q187 616 196 608Q204 599 211 589Q218 579 219 574ZM288 329 428 336 414 239 292 254ZM285 607H317V114Q317 108 310 92Q304 77 293 57H264V536Q264 545 270 564Q277 584 285 607Z";
const UNIT = 48 / 603;
const STEM = { x: (150 - 261) * UNIT, y: 27.5 - 300 * UNIT };

/** The fields of dots that a letter fills up with, and opens in. */
function dots(
  pen: Pen,
  size: number,
  columns: [number, number],
  rows: [number, number],
  at: { x: number; y: number },
  radius: (x: number, y: number, i: number, j: number) => number,
): void {
  pen.beginPath();
  for (let j = rows[0]; j <= rows[1]; j++)
    for (let i = columns[0]; i <= columns[1]; i++) {
      const [x, y] = [at.x + (i + (j & 1) / 2) * size, at.y + j * size * 0.87];
      const r = radius(x, y, i, j);
      if (r <= 0) continue;
      pen.moveTo(x + r, y);
      pen.arc(x, y, r, 0, TURN);
    }
  pen.fill();
}

/** Draws the moment `ms` milliseconds in. Where the ink has opened there is nothing: the page shows. */
export function drawOpening(
  pen: Pen,
  ms: number,
  { width, height }: Size,
  { paper, ink, spot }: OpeningColours,
): void {
  const unit = Math.min(330, width * 0.85) / 84;
  const middle = height * 0.47;
  const near = inOut(part(ms, 1400, 2420));
  const zoom = grow(1, Math.max(width / (10.4 * unit), height / (34 * unit)) * 1.15, near);
  const hit = part(ms, 960, 1180);
  const isStriking = hit > 0 && hit < 1;
  pen.globalAlpha = 1;
  pen.globalCompositeOperation = "source-over";
  pen.fillStyle = paper;
  pen.fillRect(0, 0, width, height);

  pen.save();
  // The camera goes to the stem of the letter while it comes closer.
  pen.translate(
    mix(width / 2 + STEM.x * unit, width / 2, near),
    mix(middle + STEM.y * unit, height / 2, near) +
      (isStriking ? Math.sin(hit * 20) * (1 - hit) * 4 : 0),
  );
  pen.scale(unit * zoom, unit * zoom);
  pen.translate(-STEM.x, -STEM.y);

  // The roller, and the rules it leaves.
  for (const [t, y, thick, colour, to] of [
    [part(ms, 80, 420), -35, 5, ink, 1],
    [part(ms, 230, 570), -28, 1.4, ink, -1],
    [part(ms, 640, 960), 36, 3, spot, 1],
  ] as const) {
    const long = 66 * inOut(t);
    pen.fillStyle = colour;
    pen.fillRect(to > 0 ? -33 : 33 - long, y, long, thick);
    if (t <= 0 || t >= 1) continue;
    pen.fillStyle = spot;
    pen.beginPath();
    pen.roundRect((to > 0 ? long - 33 : 33 - long) - 1.3, y - 4, 2.6, thick + 8, 1.3);
    pen.fill();
  }

  const inked = part(ms, 380, 940);
  if (inked > 0) {
    const pressed = hit > 0 ? 1 + 0.16 * (1 - out(hit)) : 1;
    pen.translate(0, 3.5);
    pen.scale(pressed, pressed);
    pen.translate(0, 24);
    pen.scale(UNIT, -UNIT);
    pen.translate(-261, 0);
    pen.save();
    pen.clip(new Path2D(F));
    if (ms >= 960) {
      pen.fillStyle = ink;
      pen.fillRect(-100, -100, 800, 900);
    } else {
      pen.fillStyle = spot;
      dots(pen, 26, [-2, 23], [-31, 2], { x: 0, y: 640 }, (_x, _y, i, j) => {
        return 26 * 0.64 * out(inked * 2.1 + j / 32 - 0.2 * chance(i, -j));
      });
    }
    // The ink opens in dots, from the middle of the stem.
    const open = part(ms, 1820, OPENING_MS);
    if (open > 0) {
      const scale = unit * zoom * UNIT;
      const far = Math.hypot(width, height) / 2 / scale;
      const size = 44 / scale;
      const count = Math.ceil(far / size / 0.87) + 1;
      pen.globalCompositeOperation = "destination-out";
      pen.globalAlpha = between(open * 6);
      dots(pen, size, [-count, count], [-count, count], { x: 150, y: 300 }, (x, y) => {
        const away = Math.hypot(x - 150, y - 300) / far;
        return away > 1.15 ? 0 : size * 0.62 * inOut(between(open * 1.6 - away * 0.55));
      });
    }
    pen.restore();
  }
  pen.restore();

  // What flies when it is struck.
  if (!isStriking) return;
  pen.fillStyle = ink;
  for (let i = 0; i < 34; i++) {
    const turn = chance(i, 5) * TURN;
    const far = (16 + 34 * chance(i, 6) * out(hit)) * unit;
    pen.globalAlpha = 1 - hit;
    pen.beginPath();
    pen.arc(
      width / 2 + Math.cos(turn) * far,
      middle + 3.5 * unit + Math.sin(turn) * far * 1.1,
      (0.3 + 0.8 * chance(i, 7)) * unit * (1 - hit / 2),
      0,
      TURN,
    );
    pen.fill();
  }
}
