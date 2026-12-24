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
    // What is given is brought to the grain: a tenth of a unit, 1/255, a millisecond.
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
