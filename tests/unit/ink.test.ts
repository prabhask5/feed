// The drawing engine (spec 09): what a sketch is, how it is written down, and what its
// strokes look like.
import { describe, expect, it } from "vitest";
import {
  BadSketch,
  decodeSketch,
  drawing,
  encodeSketch,
  quantize,
  quantizeSize,
  type Sketch,
  type Stroke,
  strokeOutline,
  strokePath,
  TOOLS,
  UnknownSketchVersion,
  VERSION,
  eraseArea,
  eraseStrokes,
  History,
  InputFilter,
  pressureOf,
  tiltOf,
  replay,
  REPLAY_CAP_MS,
} from "@feed/ink";
import { rng } from "@feed/shared/rng";

/** An invented sketch: a few strokes that wander, pressed as a hand presses. */
function invent(seed: number, strokes = 12, points = 60): Sketch {
  const r = rng(seed);
  const aspect = (["square", "landscape", "portrait"] as const)[seed % 3] as Sketch["aspect"];
  let t = 0;
  return {
    aspect,
    strokes: Array.from({ length: 1 + (seed % strokes) }, (): Stroke => {
      let [x, y] = [r.next() * 1000, r.next() * 750];
      t += Math.floor(r.next() * 900);
      return {
        tool: TOOLS[Math.floor(r.next() * TOOLS.length)] as Stroke["tool"],
        ink: Math.floor(r.next() * 5),
        size: quantizeSize(2 + r.next() * 30),
        points: Array.from({ length: 1 + Math.floor(r.next() * points) }, () => {
          x += (r.next() - 0.5) * 40;
          y += (r.next() - 0.5) * 40;
          t += Math.floor(r.next() * 24);
          return quantize(x, y, r.next(), t);
        }),
      };
    }),
  };
}

describe("a sketch written down", () => {
  it("is read back exactly as it was, whatever it is", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const sketch = invent(seed);
      const text = encodeSketch(sketch);
      expect(text.startsWith(VERSION)).toBe(true);
      expect(decodeSketch(text), `seed ${seed}`).toEqual(sketch);
      // And written down again, it is the same text.
      expect(encodeSketch(decodeSketch(text))).toBe(text);
    }
  });

  it("keeps the edges of what a point can be", () => {
    const edge: Sketch = {
      aspect: "portrait",
      strokes: [
        {
          tool: "marker",
          ink: 4,
          size: quantizeSize(200),
          points: [
            quantize(-200, 1200, 0, 0),
            quantize(1200, -200, 1, 3_600_000),
            quantize(0.04, 999.96, 0.5, 3_600_000),
          ],
        },
        { tool: "pencil", ink: 0, size: quantizeSize(0.01), points: [] },
      ],
    };
    expect(decodeSketch(encodeSketch(edge))).toEqual(edge);
    expect(decodeSketch(encodeSketch({ aspect: "square", strokes: [] }))).toEqual({
      aspect: "square",
      strokes: [],
    });
    // What the pad is given is brought to the grain: a tenth of a unit, 1/255, a millisecond.
    expect(quantize(123.456, -999, 2, 10.6)).toEqual([123.5, -200, 1, 11]);
  });

  it("is small: a doodle of a thousand points is a few kilobytes", () => {
    const doodle = invent(7, 1, 1);
    doodle.strokes = Array.from({ length: 10 }, (_, s) => ({
      tool: "pencil" as const,
      ink: 0,
      size: 8,
      points: Array.from({ length: 100 }, (_, i) =>
        quantize(
          100 + i * 6 + s,
          200 + Math.sin(i / 8) * 80 + s * 40,
          0.4 + 0.3 * Math.sin(i / 5),
          s * 2000 + i * 8,
        ),
      ),
    }));
    expect(encodeSketch(doodle).length).toBeLessThan(10_000);
  });

  it("of another version is refused by name, and one that is damaged is refused, never crashed on", () => {
    const good = encodeSketch(invent(42));
    expect(() => decodeSketch(`2${good.slice(1)}`)).toThrow(UnknownSketchVersion);
    expect(() => decodeSketch("")).toThrow(UnknownSketchVersion);
    expect(() => decodeSketch("1not base64 at all!")).toThrow(BadSketch);
    // Cut short anywhere, or with anything changed, it is refused or read as some sketch:
    // it never throws anything else, and never takes long.
    const r = rng(9);
    const started = performance.now();
    for (let i = 0; i < 400; i++) {
      const cut = good.slice(0, 1 + Math.floor(r.next() * (good.length - 1)));
      const at = 1 + Math.floor(r.next() * (good.length - 1));
      const changed = good.slice(0, at) + "AZaz09+/"[Math.floor(r.next() * 8)] + good.slice(at + 1);
      for (const text of [
        cut,
        changed,
        `1${btoa(String.fromCharCode(0, 255, 255, 255, 255, 255, 255, 127))}`,
      ]) {
        try {
          decodeSketch(text);
        } catch (error) {
          expect(error).toBeInstanceOf(BadSketch);
        }
      }
    }
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("the shape of a stroke", () => {
  const line = (tool: Stroke["tool"], pressure: number): Stroke => ({
    tool,
    ink: 1,
    size: 20,
    points: Array.from({ length: 40 }, (_, i) => quantize(100 + i * 20, 500, pressure, i * 8)),
  });
  /** How thick a level stroke is at its middle. */
  const thickness = (stroke: Stroke) => {
    const middle = strokeOutline(stroke).filter(
      ([x]) => (x as number) > 400 && (x as number) < 600,
    );
    const ys = middle.map(([, y]) => y as number);
    return Math.max(...ys) - Math.min(...ys);
  };

  it("is wider the harder it is pressed, for the pencil and the pen", () => {
    for (const tool of ["pencil", "pen"] as const) {
      const [light, firm, hard] = [
        thickness(line(tool, 0.15)),
        thickness(line(tool, 0.5)),
        thickness(line(tool, 0.95)),
      ];
      expect(light, tool).toBeLessThan(firm);
      expect(firm, tool).toBeLessThan(hard);
      expect(hard / light, tool).toBeGreaterThan(1.5);
    }
    // The pencil answers pressure more than the pen does.
    expect(thickness(line("pencil", 0.95)) / thickness(line("pencil", 0.15))).toBeGreaterThan(
      thickness(line("pen", 0.95)) / thickness(line("pen", 0.15)),
    );
  });

  it("is the same width whatever the pressure, for the marker", () => {
    expect(thickness(line("marker", 0.1))).toBeCloseTo(thickness(line("marker", 0.9)), 5);
    expect(thickness(line("marker", 0.5))).toBeCloseTo(20, 0);
  });

  it("is a closed path, the same every time, and a sketch is its strokes in its inks", () => {
    const stroke = line("pen", 0.6);
    const d = strokePath(stroke);
    expect(d).toMatch(/^M[\d.-]+ [\d.-]+Q[\d. -]+Z$/);
    expect(strokePath(stroke)).toBe(d);
    // A dot is a shape too; nothing at all is not.
    expect(strokePath({ ...stroke, points: [quantize(500, 500, 0.5, 0)] })).not.toBe("");
    expect(strokePath({ ...stroke, points: [] })).toBe("");
    const sketch = invent(11);
    const drawn = drawing(sketch);
    expect([drawn.width, drawn.height]).toEqual(
      sketch.aspect === "square"
        ? [1000, 1000]
        : sketch.aspect === "landscape"
          ? [1000, 750]
          : [750, 1000],
    );
    // Graphite is marked as such, for its grain; the pen and the marker are not.
    expect(drawn.paths.map((p) => p.grain === true)).toEqual(
      sketch.strokes.filter((s) => s.points.length > 0).map((s) => s.tool === "pencil"),
    );
    expect(drawn.paths.map((p) => p.ink)).toEqual(
      sketch.strokes.filter((s) => s.points.length > 0).map((s) => s.ink),
    );
    expect(new Set(drawn.paths.map((p) => p.opacity)).size).toBeGreaterThanOrEqual(1);
  });
});

describe("what the pad makes of a pointer", () => {
  it("a finger draws until a pen has been seen; then it is a palm, and the pen draws", () => {
    const filter = new InputFilter();
    expect(filter.draws("touch")).toBe(true);
    // Two fingers move the sheet; they never draw.
    expect(filter.draws("touch", 2)).toBe(false);
    expect(filter.draws("mouse")).toBe(true);
    expect(filter.penSeen).toBe(false);
    expect(filter.draws("pen")).toBe(true);
    expect(filter.penSeen).toBe(true);
    expect(filter.draws("touch")).toBe(false);
    expect(filter.draws("touch", 2)).toBe(false);
    expect(filter.draws("pen")).toBe(true);
    expect(filter.draws("mouse")).toBe(true);
    // Another session starts afresh.
    expect(new InputFilter().draws("touch")).toBe(true);
  });

  it("a pen says how hard it presses; a finger presses lighter the faster it moves", () => {
    expect(pressureOf("pen", 0.37, 5)).toBe(0.37);
    expect(pressureOf("pen", 1.4, 0)).toBe(1);
    // A pen held low draws broader: nothing up to twenty degrees, half as much again by seventy.
    expect(pressureOf("pen", 0.4, 0, 20)).toBe(0.4);
    expect(pressureOf("pen", 0.4, 0, 45)).toBeCloseTo(0.5, 5);
    expect(pressureOf("pen", 0.4, 0, 70)).toBeCloseTo(0.6, 5);
    expect(pressureOf("pen", 0.4, 0, 90)).toBeCloseTo(0.6, 5);
    expect(pressureOf("pen", 0.9, 0, 80)).toBe(1);
    expect(tiltOf(30, 40)).toBe(50);
    expect(tiltOf(90, 90)).toBe(90);
    expect(tiltOf(Number.NaN, 0)).toBe(0);
    // A finger has no lean.
    expect(pressureOf("touch", 0, 0, 80)).toBe(pressureOf("touch", 0, 0));
    const [slow, quick, fast] = [
      pressureOf("touch", 0.5, 0),
      pressureOf("touch", 0.5, 1.5),
      pressureOf("touch", 0.5, 30),
    ];
    expect(slow).toBeGreaterThan(quick);
    expect(quick).toBeGreaterThan(fast);
    expect(slow).toBeLessThanOrEqual(1);
    expect(fast).toBeGreaterThan(0);
    // A pen that reports nothing (some styluses) is treated as a finger is.
    expect(pressureOf("pen", 0, 0)).toBe(slow);
    expect(pressureOf("mouse", 0.5, 0)).toBe(slow);
  });
});

describe("undo, redo and the eraser", () => {
  const dash = (x: number, y = 500): Stroke => ({
    tool: "pen",
    ink: 1,
    size: 10,
    points: Array.from({ length: 11 }, (_, i) => quantize(x + i * 10, y, 0.5, i * 8)),
  });

  it("goes back a stroke at a time and forward again, until something new is drawn", () => {
    const history = new History();
    expect([history.canUndo, history.canRedo]).toEqual([false, false]);
    const [a, b, c] = [dash(0), dash(200), dash(400)];
    history.add(a);
    history.add(b);
    expect(history.strokes).toEqual([a, b]);
    expect(history.undo()).toEqual([a]);
    expect(history.undo()).toEqual([]);
    expect(history.undo()).toEqual([]);
    expect(history.redo()).toEqual([a]);
    expect([history.canUndo, history.canRedo]).toEqual([true, true]);
    // Drawing after going back leaves nothing to go forward to.
    history.add(c);
    expect(history.strokes).toEqual([a, c]);
    expect(history.canRedo).toBe(false);
    expect(history.redo()).toEqual([a, c]);
    // Rubbing out is a step like any other.
    history.commit(eraseStrokes(history.strokes, 450, 500, 5));
    expect(history.strokes).toEqual([a]);
    expect(history.undo()).toEqual([a, c]);
  });

  it("the stroke eraser takes whole strokes it touches; the area eraser takes what is under it", () => {
    const strokes = [dash(0), dash(200), dash(0, 700)];
    // Nothing under it: the very same list, so nothing is committed.
    expect(eraseStrokes(strokes, 900, 900, 20)).toBe(strokes);
    expect(eraseArea(strokes, 900, 900, 20)).toBe(strokes);
    expect(eraseStrokes(strokes, 250, 500, 10)).toEqual([strokes[0], strokes[2]]);
    // Near enough counts: the stroke has a width of its own.
    expect(eraseStrokes(strokes, 50, 512, 8)).toEqual([strokes[1], strokes[2]]);

    const rubbed = eraseArea(strokes, 250, 500, 12);
    expect(rubbed).toHaveLength(4);
    const [left, right] = [rubbed[1] as Stroke, rubbed[2] as Stroke];
    expect(left.points.at(-1)![0]).toBeLessThan(250 - 12);
    expect(right.points[0]![0]).toBeGreaterThan(250 + 12);
    expect(left.points.length + right.points.length).toBeLessThan(11);
    expect([left.tool, left.ink, left.size]).toEqual(["pen", 1, 10]);
    // Rubbed out at its end, a stroke is one shorter stroke; rubbed out whole, it is gone.
    expect(eraseArea([dash(0)], 100, 500, 12)).toHaveLength(1);
    expect(eraseArea([dash(0)], 50, 500, 200)).toEqual([]);
  });
});

describe("watching a sketch being drawn again", () => {
  const sketch: Sketch = {
    aspect: "square",
    strokes: [
      {
        tool: "pen",
        ink: 1,
        size: 8,
        points: [0, 100, 200, 300].map((t) => quantize(t, 100, 0.5, t)),
      },
      {
        tool: "pen",
        ink: 2,
        size: 8,
        points: [1000, 1100, 1200].map((t) => quantize(t / 2, 300, 0.5, t)),
      },
    ],
  };

  it("is at the pace it was drawn, a point at a time, pauses and all", () => {
    const again = replay(sketch);
    expect([again.duration, again.speed]).toEqual([1200, 1]);
    expect(again.at(0).map((s) => s.points.length)).toEqual([1]);
    expect(again.at(150).map((s) => s.points.length)).toEqual([2]);
    // Between the strokes the pen is in the air.
    expect(again.at(700).map((s) => s.points.length)).toEqual([4]);
    expect(again.at(1100).map((s) => s.points.length)).toEqual([4, 2]);
    expect(again.at(1200)).toEqual(sketch.strokes);
    expect(again.at(99_999)).toEqual(sketch.strokes);
    // A finished stroke is the stroke itself, not a copy: it need not be outlined again.
    expect(again.at(700)[0]).toBe(sketch.strokes[0]);
  });

  it("takes eight seconds at most, however long the drawing took", () => {
    const slow: Sketch = {
      aspect: "square",
      strokes: sketch.strokes.map((s) => ({
        ...s,
        points: s.points.map(([x, y, p, t]) => quantize(x, y, p, t * 100)),
      })),
    };
    const again = replay(slow);
    expect(again.duration).toBe(REPLAY_CAP_MS);
    expect(again.speed).toBe(15);
    expect(again.at(4000).map((s) => s.points.length)).toEqual([4]);
    expect(again.at(REPLAY_CAP_MS)).toEqual(slow.strokes);
    expect(replay({ aspect: "square", strokes: [] })).toMatchObject({ duration: 0, speed: 1 });
  });
});
