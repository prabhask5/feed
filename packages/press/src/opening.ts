// How Feed opens (spec 23): the icon's two sheets lie there, a roller rules the upper one, the F comes up in
// dots and is struck like type, and its ink opens onto the paper that is behind it. A moment is drawn from the time alone,
// so it can be drawn anywhere: in a worker when the app starts, and in a journey of the demo.

export const OPENING_MS = 2600;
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

/** The drawing of the icon (scripts/icon), whose square is 512 wide. A unit test holds this to it. */
const SHEETS = {
  under: "M112 66H404V450H112Z",
  upper: "M96 52H350L416 118V460H96Z",
  fold: "M350 52L416 118H350Z",
};
const COLOURS = {
  day: { under: "#7f93d6", upper: "#f3c0b1", fold: "#d99a8c" },
  night: { under: "#8fa3e8", upper: "#f3c9bd", fold: "#d29d90" },
};
const INK = "#2a1a22";
const SPOT = "#2b4596";
/** The rules of the upper sheet: from the left, from the top, how long and how thick. */
const RULES = [
  [126, 84, 196, 20],
  [126, 112, 196, 6],
  [126, 418, 260, 16],
] as const;
const F =
  "M299 607H507L494 418H423L412 522L296 536ZM219 77 293 57 265 3Q244 1 221.0 -2.0Q198 -5 177.5 -7.5Q157 -10 142.5 -11.0Q128 -12 124 -11Q115 -8 106.0 0.5Q97 9 90.5 18.5Q84 28 82 33V530L27 550V605Q44 607 67.5 609.5Q91 612 114.5 614.5Q138 617 155.5 618.5Q173 620 178 619Q187 616 195.5 607.5Q204 599 211.0 589.0Q218 579 219 574ZM288 329 428 336 414 239 292 254ZM285 607H317V114Q317 108 310.5 92.5Q304 77 293 57H264V536Q264 545 270.5 564.5Q277 584 285 607Z";
/** How large the F is drawn, and where: its left, and the line it stands on. */
const UNIT = 0.39138;
const AT = { x: 153.85075, y: 398 };
/** The middle of its stem, which is where the camera goes. */
const STEM = { x: AT.x + 150 * UNIT, y: AT.y - 300 * UNIT };
const LEAN = (-6 * Math.PI) / 180;
/** Where that is once the sheet leans. */
const EYE = {
  x: Math.cos(LEAN) * (STEM.x - 256) - Math.sin(LEAN) * (STEM.y - 256),
  y: Math.sin(LEAN) * (STEM.x - 256) + Math.cos(LEAN) * (STEM.y - 256),
};

/** Whether a colour is a dark one: what stands on it is the drawing for the night. */
const isDark = (colour: string): boolean => {
  const hex = /^#(..)(..)(..)$/
    .exec(colour)
    ?.slice(1)
    .map((each) => Number.parseInt(each, 16));
  const [red = 255, green = 255, blue = 255] = hex ?? (colour.match(/[\d.]+/g) ?? []).map(Number);
  return red + green + blue < 384;
};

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
  /** What the sheet is made of that lies under it. */
  paper: string,
): void {
  // The drawing's square is 84 of these wide.
  const unit = Math.min(330, width * 0.85) / 84;
  const scale = (unit * 84) / 512;
  const middle = height * 0.47;
  const near = inOut(part(ms, 1400, 2420));
  const zoom = grow(1, Math.max(width / (51 * scale), height / (167 * scale)) * 1.15, near);
  const hit = part(ms, 960, 1180);
  const isStriking = hit > 0 && hit < 1;
  const colours = COLOURS[isDark(paper) ? "night" : "day"];
  pen.globalAlpha = 1;
  pen.globalCompositeOperation = "source-over";
  pen.fillStyle = paper;
  pen.fillRect(0, 0, width, height);

  pen.save();
  // The camera goes to the stem of the letter while it comes closer, and stands upright before it.
  pen.translate(
    mix(width / 2 + EYE.x * scale, width / 2, near),
    mix(middle + EYE.y * scale, height / 2, near) +
      (isStriking ? Math.sin(hit * 20) * (1 - hit) * 4 : 0),
  );
  pen.scale(scale * zoom, scale * zoom);
  pen.rotate(-LEAN * near);
  pen.translate(-EYE.x, -EYE.y);

  // The two sheets lie there from the start.
  const sheet = (lean: number, colour: string, shape: string) => {
    pen.save();
    pen.rotate(lean);
    pen.translate(-256, -256);
    pen.fillStyle = colour;
    pen.fill(new Path2D(shape));
    pen.restore();
  };
  sheet((9 * Math.PI) / 180, colours.under, SHEETS.under);
  sheet(LEAN, colours.upper, SHEETS.upper);
  sheet(LEAN, colours.fold, SHEETS.fold);
  pen.rotate(LEAN);
  pen.translate(-256, -256);

  // The roller, and the rules it leaves.
  for (const [t, [left, top, whole, thick], colour, to] of [
    [part(ms, 80, 420), RULES[0], INK, 1],
    [part(ms, 230, 570), RULES[1], INK, -1],
    [part(ms, 640, 960), RULES[2], SPOT, 1],
  ] as const) {
    const long = whole * inOut(t);
    pen.fillStyle = colour;
    pen.fillRect(to > 0 ? left : left + whole - long, top, long, thick);
    if (t <= 0 || t >= 1) continue;
    pen.fillStyle = SPOT;
    pen.beginPath();
    pen.roundRect((to > 0 ? left + long : left + whole - long) - 6, top - 14, 12, thick + 28, 6);
    pen.fill();
  }

  const inked = part(ms, 380, 940);
  if (inked > 0) {
    const pressed = hit > 0 ? 1 + 0.16 * (1 - out(hit)) : 1;
    // (Struck, it is larger for a moment, from its middle.)
    pen.translate(AT.x + 261 * UNIT, AT.y - 302 * UNIT);
    pen.scale(pressed, pressed);
    pen.translate(-261 * UNIT, 302 * UNIT);
    pen.scale(UNIT, -UNIT);
    pen.save();
    pen.clip(new Path2D(F));
    if (ms >= 960) {
      pen.fillStyle = INK;
      pen.fillRect(-100, -100, 800, 900);
    } else {
      pen.fillStyle = SPOT;
      dots(pen, 26, [-2, 23], [-31, 2], { x: 0, y: 640 }, (_x, _y, i, j) => {
        return 26 * 0.64 * out(inked * 2.1 + j / 32 - 0.2 * chance(i, -j));
      });
    }
    // The ink opens in dots, from the middle of the stem.
    const open = part(ms, 1820, OPENING_MS);
    if (open > 0) {
      const drawn = scale * zoom * UNIT;
      const far = Math.hypot(width, height) / 2 / drawn;
      const size = 44 / drawn;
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
  pen.fillStyle = INK;
  // (Out of the F, and as far for its size as it always flew.)
  const piece = unit * 0.81;
  for (let i = 0; i < 34; i++) {
    const turn = chance(i, 5) * TURN;
    const far = (16 + 34 * chance(i, 6) * out(hit)) * piece;
    pen.globalAlpha = 1 - hit;
    pen.beginPath();
    pen.arc(
      width / 2 + Math.cos(turn) * far,
      middle + (AT.y - 302 * UNIT - 256) * scale + Math.sin(turn) * far * 1.1,
      (0.3 + 0.8 * chance(i, 7)) * piece * (1 - hit / 2),
      0,
      TURN,
    );
    pen.fill();
  }
}
