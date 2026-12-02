// How a sketch is written down (spec 09): one character for the version of the format, then
// the strokes as variable-length integers in base64. Positions are in tenths of a unit and
// each point is written as its difference from the one before, so a point is two or three
// bytes and a doodle a few kilobytes. `fd_sketches.data` holds exactly this text.
import { INKS, type Point, quantizeSize, type Sketch, type Stroke, TOOLS } from "./model.ts";

/** The version this code writes. A sketch that begins with any other character is not read. */
export const VERSION = "1";
const ASPECTS = ["square", "landscape", "portrait"] as const;

export class UnknownSketchVersion extends Error {
  constructor(version: string) {
    super(
      `This sketch was written in a format (version "${version}") that this edition of Feed cannot read.`,
    );
    this.name = "UnknownSketchVersion";
  }
}

export class BadSketch extends Error {
  constructor(why: string) {
    super(`This sketch cannot be read: ${why}.`);
    this.name = "BadSketch";
  }
}

/** Signed integers as unsigned ones, small in either direction staying small. */
const zigzag = (n: number) => (n < 0 ? -2 * n - 1 : 2 * n);
const unzigzag = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);

export function encodeSketch(sketch: Sketch): string {
  const bytes: number[] = [];
  const put = (value: number) => {
    // Seven bits a byte, the eighth saying that more follow. Arithmetic, not shifts: a
    // time in milliseconds may not fit in 32 bits.
    let rest = value;
    while (rest >= 128) {
      bytes.push((rest % 128) + 128);
      rest = Math.floor(rest / 128);
    }
    bytes.push(rest);
  };
  put(ASPECTS.indexOf(sketch.aspect));
  put(sketch.strokes.length);
  for (const stroke of sketch.strokes) {
    put(TOOLS.indexOf(stroke.tool));
    put(stroke.ink);
    put(Math.round(stroke.size * 10));
    put(stroke.points.length);
    let [x, y, t] = [0, 0, 0];
    for (const point of stroke.points) {
      const [px, py, pt] = [Math.round(point[0] * 10), Math.round(point[1] * 10), point[3]];
      put(zigzag(px - x));
      put(zigzag(py - y));
      put(Math.round(point[2] * 255));
      put(zigzag(pt - t));
      [x, y, t] = [px, py, pt];
    }
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.slice(i, i + 8192));
  return VERSION + btoa(binary);
}

export function decodeSketch(text: string): Sketch {
  const version = text.slice(0, 1);
  if (version !== VERSION) throw new UnknownSketchVersion(version);
  let binary: string;
  try {
    binary = atob(text.slice(1));
  } catch {
    throw new BadSketch("it is not base64");
  }
  let at = 0;
  const take = (): number => {
    let value = 0;
    let scale = 1;
    for (;;) {
      if (at >= binary.length) throw new BadSketch("it ends in the middle of a number");
      const byte = binary.charCodeAt(at++);
      value += (byte % 128) * scale;
      if (byte < 128) return value;
      scale *= 128;
      if (scale > 2 ** 49) throw new BadSketch("a number in it is too long");
    }
  };
  const aspect = ASPECTS[take()];
  if (!aspect) throw new BadSketch("its sheet is of no shape Feed knows");
  const count = take();
  // No more strokes or points than there are bytes to write them in: a count that says
  // otherwise is not believed, and nothing is set aside for it.
  if (count > binary.length) throw new BadSketch("it says it has more strokes than it could hold");
  const strokes: Stroke[] = [];
  for (let s = 0; s < count; s++) {
    const tool = TOOLS[take()];
    const ink = take();
    const size = take() / 10;
    const n = take();
    if (!tool || ink >= INKS)
      throw new BadSketch("a stroke is drawn with a tool or an ink Feed does not have");
    if (n > binary.length)
      throw new BadSketch("a stroke says it has more points than it could hold");
    const points: Point[] = [];
    let [x, y, t] = [0, 0, 0];
    for (let p = 0; p < n; p++) {
      x += unzigzag(take());
      y += unzigzag(take());
      const pressure = take();
      t += unzigzag(take());
      if (pressure > 255) throw new BadSketch("a point is pressed harder than can be");
      points.push([x / 10, y / 10, pressure / 255, t]);
    }
    strokes.push({ tool, ink, size: quantizeSize(size), points });
  }
  if (at !== binary.length) throw new BadSketch("there is more after its last stroke");
  return { aspect, strokes };
}
