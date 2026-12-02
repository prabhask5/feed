// The constellation's layout (spec 14): thoughts that are alike are set near each other, the
// same thoughts give the same sheet, and a thought outside the sample goes among its like.
import { describe, expect, it } from "vitest";
import { rng } from "@feed/shared/rng";
import { type AtlasPoint, fitAtlas, kept, place } from "@web/lib/server/meaning/map.ts";

/** Vectors of length one in 384 dimensions, in three kinds: each kind leans along its own few axes. */
function kinds(perKind: number, seed = 5) {
  const r = rng(seed);
  const out: { id: string; kind: number; vector: Float32Array }[] = [];
  for (let kind = 0; kind < 3; kind++)
    for (let n = 0; n < perKind; n++) {
      const v = new Float32Array(384);
      for (let d = 0; d < 384; d++) v[d] = (r.next() - 0.5) * 0.25;
      for (let d = kind * 20; d < kind * 20 + 20; d++) v[d] = (v[d] as number) + 1;
      const norm = Math.hypot(...v);
      out.push({ id: `${kind}-${n}`, kind, vector: v.map((x) => x / norm) });
    }
  return out;
}
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);
const middle = (points: { x: number; y: number }[]) => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});

describe("the constellation's layout", () => {
  const sample = kinds(60);
  const atlas = fitAtlas(sample);
  const ofKind = (kind: number) => atlas.filter((_, i) => sample[i]!.kind === kind);

  it("sets like thoughts together and unlike thoughts apart, inside the sheet", () => {
    expect(atlas).toHaveLength(180);
    for (const point of atlas) {
      expect(Math.abs(point.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(point.y)).toBeLessThanOrEqual(1);
    }
    // The sheet is used: the points reach its edge in at least one direction.
    expect(Math.max(...atlas.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))))).toBeCloseTo(1, 5);
    const middles = [0, 1, 2].map((kind) => middle(ofKind(kind)));
    for (let kind = 0; kind < 3; kind++) {
      const spread = Math.max(...ofKind(kind).map((p) => apart(p, middles[kind]!)));
      for (let other = 0; other < 3; other++)
        if (other !== kind)
          expect(apart(middles[kind]!, middles[other]!)).toBeGreaterThan(spread * 1.5);
    }
  });

  it("gives the same sheet for the same thoughts", () => {
    const again = fitAtlas(sample);
    expect(again.map((p) => [p.x, p.y])).toEqual(atlas.map((p) => [p.x, p.y]));
  });

  it("puts a thought outside the sample among its like, and a thought of the sample where it is", () => {
    const others = kinds(10, 99);
    for (const other of others) {
      const [x, y] = place(atlas, other.vector);
      const middles = [0, 1, 2].map((kind) => apart({ x, y }, middle(ofKind(kind))));
      expect(middles.indexOf(Math.min(...middles))).toBe(other.kind);
    }
    expect(place(atlas, atlas[7]!.vector)).toEqual([atlas[7]!.x, atlas[7]!.y]);
  });

  it("manages with next to nothing", () => {
    expect(fitAtlas([])).toEqual([]);
    expect(place([], new Float32Array(384))).toEqual([0, 0]);
    const few = fitAtlas(kinds(1)) as AtlasPoint[];
    expect(few.map((p) => [p.x, p.y])).toEqual([
      [-1, 0],
      [0, 0],
      [1, 0],
    ]);
    expect([kept(0.12345), kept(-3), kept(1.5)]).toEqual([0.123, -1, 1]);
  });
});
