// The art toolkit (spec 03): every function is deterministic, and the art it makes is sound.
import { describe, expect, it } from "vitest";
import * as paper from "@feed/paper";
import {
  grainMask,
  inkMask,
  markerMask,
  paperTile,
  STOCKS,
  TILE,
  washMask,
} from "@feed/paper/paper";

const box = paper.rectangle(0, 0, 100, 60);
const disc = paper.oval(50, 30, 40, 24);

/** Every primitive that returns path data, called with a seed. */
const PRIMITIVES: Record<string, (seed: number) => string> = {
  line: (seed) => paper.line([0, 0], [80, 20], { seed }),
  polyline: (seed) => paper.polyline(box, { seed, tool: "ink" }, true),
  rect: (seed) => paper.rect(0, 0, 100, 60, { seed, tool: "chalk" }),
  ellipse: (seed) => paper.ellipse(50, 30, 40, 24, { seed }),
  arc: (seed) => paper.arc(50, 50, 30, 0, Math.PI, { seed }),
  curve: (seed) =>
    paper.curve(
      [
        [0, 0],
        [30, 20],
        [60, 5],
        [90, 30],
      ],
      { seed, tool: "marker" },
    ),
  brush: (seed) =>
    paper.brush(
      [
        [0, 0],
        [30, 20],
        [60, 5],
      ],
      { seed, width: 8 },
    ),
  hatch: (seed) => paper.hatch(box, { seed }),
  crossHatch: (seed) => paper.crossHatch(disc, { seed }),
  scribble: (seed) => paper.scribble(box, { seed }),
  stipple: (seed) => paper.stipple(disc, { seed }),
  ornament: (seed) => paper.ornament("fern", seed),
  moon: (seed) => paper.moon(0.3, seed),
  weather: (seed) => paper.weather("rain", seed),
  numerals: (seed) => paper.numerals("2027", { seed }).d,
  tape: (seed) => paper.tape(84, 22, seed),
  paperClip: (seed) => paper.paperClip(seed),
  pinShadow: (seed) => paper.pinShadow(seed),
  staple: (seed) => paper.staple(24, seed),
  blob: (seed) => paper.blob(50, 30, 40, 24, seed),
  tornEdges: (seed) => paper.tornEdges(seed, { top: 5, left: 3 }),
  stamp: (seed) => JSON.stringify(paper.stamp("ticket", 180, 24, seed)),
  bars: (seed) => JSON.stringify(paper.bars([1, 4, 2, 0], { width: 100, height: 40, seed })),
  threadString: (seed) => paper.threadString(seed),
  tornEdge: (seed) => paper.tornEdge(seed),
  trend: (seed) => paper.trend([1, 4, 2, 0], { width: 100, height: 40, seed }),
  heat: (seed) => JSON.stringify(paper.heat([0, 1, 2, 3, 4, -1], { columns: 3, cell: 10, seed })),
  dial: (seed) => JSON.stringify(paper.dial([1, 0, 3, 2], { size: 100, seed })),
  coastline: (seed) => paper.coastline(400, seed),
  wear: (seed) => JSON.stringify(paper.wear(seed)),
  scene: (seed) => JSON.stringify(paper.scene(seed)),
};

describe("the art toolkit", () => {
  it.each(Object.keys(PRIMITIVES))("%s is deterministic and seeded", (name) => {
    const make = PRIMITIVES[name]!;
    expect(make(7)).toBe(make(7));
    expect(make(7)).not.toBe(make(8));
    expect(make(7).length).toBeGreaterThan(10);
    expect(make(7)).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("covers every function the toolkit exports that draws", () => {
    const helpers = [
      "n",
      "lerp",
      "distance",
      "rectangle",
      "ellipsePoints",
      "smooth",
      "spline",
      "straight",
      "hash",
      "draw",
      "oval",
      "polar",
      "moonPhase",
      "mapHeight",
      "project",
      "unproject",
    ];
    const drawing = Object.entries(paper)
      .filter(([name, value]) => typeof value === "function" && !helpers.includes(name))
      .map(([name]) => name);
    expect(drawing.sort()).toEqual(Object.keys(PRIMITIVES).sort());
  });

  it("has more than sixty ornaments, each one drawable with every tool", () => {
    expect(paper.ORNAMENTS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(paper.ORNAMENTS).size).toBe(paper.ORNAMENTS.length);
    for (const name of paper.ORNAMENTS) {
      for (const tool of Object.keys(paper.TOOLS) as paper.ToolName[]) {
        const d = paper.ornament(name, 3, tool);
        expect(d, name).toMatch(/^M/);
        expect(d, name).not.toMatch(/NaN|undefined/);
      }
    }
    expect(() => paper.ornament("nothing", 1)).toThrow();
  });

  it("keeps an ornament inside its box, give or take the wobble of the hand", () => {
    for (const name of paper.ORNAMENTS) {
      const numbers = paper
        .ornament(name, 5, "ink")
        .match(/-?\d+(\.\d+)?/g)!
        .map(Number);
      expect(Math.min(...numbers), name).toBeGreaterThan(-12);
      expect(Math.max(...numbers), name).toBeLessThan(112);
    }
  });

  it("draws the moon in its real phase", () => {
    // 6 January 2000 was a new moon, 21 January 2000 a full one.
    expect(paper.moonPhase(Date.UTC(2000, 0, 6, 18, 14))).toBeCloseTo(0, 5);
    expect(paper.moonPhase(Date.UTC(2000, 0, 21, 4, 40))).toBeCloseTo(0.5, 1);
    expect(paper.moonPhase(Date.UTC(2026, 10, 24, 14, 53))).toBeCloseTo(0.5, 1);
    // A full moon is an empty circle; a new moon is shaded all over.
    expect(paper.moon(0, 1).length).toBeGreaterThan(paper.moon(0.5, 1).length * 1.6);
    expect(paper.moon(0.5, 1, { shade: "lit" }).length).toBeGreaterThan(
      paper.moon(0.5, 1).length * 1.6,
    );
  });

  it("gives a thought the same wear every time, within the tilt of the spec", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 400; seed++) {
      const worn = paper.wear(seed);
      expect(Math.abs(worn.tilt)).toBeLessThanOrEqual(1.5);
      expect(paper.ATTACHMENTS).toContain(worn.attachment);
      seen.add(worn.attachment);
    }
    expect(seen.size).toBe(paper.ATTACHMENTS.length);
    expect(paper.wear(9, ["none"]).attachment).toBe("none");
    expect(paper.hash("0190a0c0-0000-7000-8000-000000000000")).toBe(
      paper.hash("0190a0c0-0000-7000-8000-000000000000"),
    );
  });

  it("letters only digits, and each year differently", () => {
    expect(() => paper.numerals("20x7", { seed: 1 })).toThrow();
    const wide = paper.numerals("2027", { seed: 1 });
    expect(wide.width).toBeGreaterThan(200);
    expect(paper.numerals("2027", { seed: 1 }).d).not.toBe(paper.numerals("2072", { seed: 1 }).d);
  });

  it("puts places where they are on the map", () => {
    const [x, y] = paper.project(0, 0, 360);
    expect(x).toBe(180);
    expect(y).toBe(78);
    expect(paper.project(35, 135.77, 1000)[0]).toBeGreaterThan(paper.project(55.9, -3.2, 1000)[0]);
    expect(paper.mapHeight(360)).toBe(134);
    // And back again.
    const [lat, lng] = paper.unproject(...paper.project(40.6782, -73.9442, 1000), 1000);
    expect([lat, lng].map((n) => Number(n.toFixed(4)))).toEqual([40.6782, -73.9442]);
  });
});

describe("baked paper and textures", () => {
  const seamless = (pixels: { width: number; height: number; data: Uint8Array }) => {
    // The first and last columns differ no more than neighbouring columns do.
    const { width, height, data } = pixels;
    const diff = (x1: number, x2: number) => {
      let total = 0;
      for (let y = 0; y < height; y++)
        total += Math.abs(data[(y * width + x1) * 4]! - data[(y * width + x2) * 4]!);
      return total / height;
    };
    return diff(width - 1, 0) <= diff(width / 2, width / 2 + 1) * 3 + 2;
  };

  it("makes every stock the same way twice, seamlessly, in both themes", () => {
    for (const stock of Object.keys(STOCKS) as (keyof typeof STOCKS)[]) {
      for (const theme of ["day", "night"] as const) {
        const tile = paperTile(stock, theme, 1);
        expect(tile.width).toBe(TILE);
        expect(tile.data).toEqual(paperTile(stock, theme, 1).data);
        expect(seamless(tile), `${stock} ${theme}`).toBe(true);
      }
      const day = paperTile(stock, "day", 1).data;
      const night = paperTile(stock, "night", 1).data;
      expect(night[0]! + night[1]! + night[2]!).toBeLessThan(200);
      if (stock !== "black") expect(day[0]! + day[1]! + day[2]!).toBeGreaterThan(400);
    }
  });

  it("makes the masks the same way twice", () => {
    expect(inkMask(1, 1).data).toEqual(inkMask(1, 1).data);
    expect(inkMask(1, 1).data).not.toEqual(inkMask(2, 1).data);
    expect(grainMask(1).data).toEqual(grainMask(1).data);
    expect(markerMask(1).data).toEqual(markerMask(1).data);
    expect(washMask(0, 1).data).toEqual(washMask(0, 1).data);
    expect(seamless(inkMask(0, 1))).toBe(true);
    // A wash fades out before its edge, so it can sit behind anything.
    const wash = washMask(0, 1);
    expect(wash.data[3]).toBe(0);
    expect(wash.data[(wash.width * (wash.height / 2) + wash.width / 2) * 4 + 3]).toBeGreaterThan(
      40,
    );
  });

  it("a column still being drawn has no far side, and its shading has not reached the top", () => {
    const whole = paper.bars([3, 4, 2], { width: 120, height: 60, seed: 5 });
    const open = paper.bars([3, 4, 2], { width: 120, height: 60, seed: 5, open: 2 });
    // The columns are where they were, and only the pencil differs.
    expect(open.columns).toEqual(whole.columns);
    expect(open.outline).not.toBe(whole.outline);
    expect(open.outline.length).toBeLessThan(whole.outline.length);
    expect(open.shade.length).toBeLessThan(whole.shade.length);
    // The same every time, and no column named is the chart as it always was.
    expect(paper.bars([3, 4, 2], { width: 120, height: 60, seed: 5, open: 2 })).toEqual(open);
    expect(paper.bars([3, 4, 2], { width: 120, height: 60, seed: 5, open: -1 })).toEqual(whole);
  });

  it("a torn slip is straight where it was ruled and ragged where it was torn; a thread wanders and arrives", () => {
    const torn = paper.tornEdge(23);
    expect(torn).toBe(paper.tornEdge(23));
    expect(torn).not.toBe(paper.tornEdge(24));
    expect(torn.startsWith("polygon(0 0, 100% 0, ")).toBe(true);
    // The tear is never deeper than four pixels, whatever the slip's size.
    const depths = [...torn.matchAll(/100% - ([\d.]+)px/g)].map((found) => Number(found[1]));
    expect(depths.length).toBeGreaterThan(8);
    expect(Math.max(...depths)).toBeLessThanOrEqual(4);
    const thread = paper.threadString(41);
    expect(thread).toBe(paper.threadString(41));
    expect(thread).toMatch(/^M[\d.]+ 0(C[\d. -]+)+$/);
    // It ends at the foot of its box and never leaves it sideways.
    expect(thread.trim().endsWith(" 100")).toBe(true);
    const xs = [...thread.matchAll(/([\d.-]+) [\d.-]+/g)].map((found) => Number(found[1]));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(8);
  });
});
