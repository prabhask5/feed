// The bar of the demo's journeys (spec 18): how a journey is cut, how far it is, and how its line bends.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import lengths from "@web/components/demo/lengths.json";
import { boxAt, farAt, partAt, pieces, type Shape } from "@web/components/demo/line";
import { goesBack, measure, partOf, partsOf } from "@web/components/demo/parts";
import { fromRoot } from "../support/paths.ts";

const MOMENTS = [
  { part: "One", says: "a" },
  { says: "b" },
  { part: "Two", says: "c", touch: true },
  { part: "Three", says: "d" },
  { says: "e", touch: true },
];

describe("the parts of a journey", () => {
  it("begin where a moment names one, and are the moments up to the next", () => {
    expect(partsOf(MOMENTS, false)).toEqual([
      { name: "One", moments: [0, 1] },
      { name: "Two", moments: [2] },
      { name: "Three", moments: [3, 4] },
    ]);
  });

  it("have nothing on a computer of what only a phone has", () => {
    expect(partsOf(MOMENTS, true)).toEqual([
      { name: "One", moments: [0, 1] },
      { name: "Three", moments: [3] },
    ]);
  });

  it("are found by a moment", () => {
    const parts = partsOf(MOMENTS, false);
    expect([0, 1, 2, 3, 4].map((at) => partOf(parts, at))).toEqual([0, 0, 1, 2, 2]);
  });

  it("are as long on the line as they take, which fills with the time", () => {
    const { ends, far, into } = measure(partsOf(MOMENTS, false), [1000, 1000, 2000, 5000, 1000]);
    expect(ends).toEqual([0.2, 0.4, 1]);
    expect(far(0, 500)).toBe(0.05);
    expect(far(3, 2500)).toBe(0.65);
    // One that takes longer than it did when it was measured waits at its end.
    expect(far(3, 9000)).toBe(0.9);
    expect(into(1, 500)).toBe(1500);
    expect(into(3, 500)).toBe(500);
  });

  it("go back to the one before only right after their beginning, as in a music player", () => {
    expect([0, 2999, 3000, 60_000].map(goesBack)).toEqual([true, true, false, false]);
  });
});

describe("the journeys as they are", () => {
  const source = readFileSync(fromRoot("apps/web/components/demo/journeys.ts"), "utf8");
  const journeys = source.split(/^const [A-Z_]+: Journey = \{$/m).slice(1);
  const told = journeys.map((body) => ({
    name: /^\s*name: "(.+)",$/m.exec(body)?.[1] as string,
    moments: body.match(/\bsays:/g)?.length ?? 0,
    parts: [...body.matchAll(/\bpart: "(.+?)"/g)].map((each) => each[1]),
    first: body.slice(body.indexOf("moments: [")),
  }));

  it("have four to eight parts each, with names of their own", () => {
    expect(told.length).toBeGreaterThanOrEqual(9);
    for (const { name, parts, first } of told) {
      expect(parts.length, name).toBeGreaterThanOrEqual(4);
      expect(parts.length, name).toBeLessThanOrEqual(8);
      expect(new Set(parts).size, name).toBe(parts.length);
      expect(first, name).toMatch(/^moments: \[\s*\{\s*part: "/);
    }
  });

  it.each(["phone", "computer"] as const)(
    "have been measured on a %s (pnpm demo:lengths)",
    (size) => {
      const measured = lengths[size] as Record<string, number[]>;
      expect(Object.fromEntries(told.map(({ name }) => [name, measured[name]?.length]))).toEqual(
        Object.fromEntries(told.map(({ name, moments }) => [name, moments])),
      );
    },
  );
});

describe("the line", () => {
  const shape: Shape = {
    bar: { x: 8, y: 56, w: 386, h: 108 },
    ring: { x: 380, y: 348, w: 20, h: 20 },
    corner: 14,
  };
  const ends = [0.25, 0.5, 1];
  const points = (path: string) =>
    path
      .slice(1)
      .split("L")
      .map((each) => each.split(" ").map(Number) as [number, number]);

  it("is straight along the foot of the open bar, with a gap between two parts", () => {
    const [first, second] = pieces(shape, 0, ends, 0.3).map(({ all }) => points(all));
    const [from, to] = [first?.[0] as [number, number], first?.at(-1) as [number, number]];
    expect(from[1]).toBe(to[1]);
    expect(from[1]).toBe(56 + 97);
    expect(from[0]).toBeCloseTo(24 + 1.6, 1);
    expect((second?.[0]?.[0] as number) - to[0]).toBeCloseTo(3.2, 1);
  });

  it("is a circle around the middle of the ring when it is collapsed", () => {
    for (const { all } of pieces(shape, 1, ends, 0))
      for (const [x, y] of points(all)) expect(Math.hypot(x - 390, y - 358)).toBeCloseTo(6.5, 0);
  });

  it("never leaves its box on the way", () => {
    for (let e = 0; e <= 1; e += 0.05) {
      const box = boxAt(shape, e);
      for (const { all } of pieces(shape, e, ends, 1))
        for (const [x, y] of points(all)) {
          expect(x).toBeGreaterThanOrEqual(box.x);
          expect(x).toBeLessThanOrEqual(box.x + box.w);
          expect(y).toBeGreaterThanOrEqual(box.y);
          expect(y).toBeLessThanOrEqual(box.y + box.h);
        }
    }
  });

  it("is filled as far as the journey is", () => {
    const filled = pieces(shape, 0, ends, 0.375).map(({ done }) => done && points(done));
    expect(filled[2]).toBe("");
    expect((filled[1] as [number, number][]).at(-1)?.[0]).toBeCloseTo(24 + 354 * 0.375, 0);
  });

  it("is touched where a finger is", () => {
    expect(farAt(shape, 24)).toBe(0);
    expect(farAt(shape, 24 + 177)).toBe(0.5);
    expect(farAt(shape, 900)).toBe(0.999);
    expect([0, 0.3, 0.999].map((far) => partAt(ends, far))).toEqual([0, 1, 2]);
  });
});

describe("the pages of the demo", () => {
  it("are the live ones: no style of the app asks whether it is the demo", () => {
    for (const file of ["edition/edition.css", "edition/name.css"])
      expect(readFileSync(fromRoot(`apps/web/components/${file}`), "utf8"), file).not.toMatch(
        /data-demo|\.demo-/,
      );
  });
});
