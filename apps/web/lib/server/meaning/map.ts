// The constellation's layout (spec 14): every thought a point on a sheet, near the thoughts
// it is like. UMAP lays out a sample of the thoughts (an "atlas"), which is as many as it
// can lay out in a few seconds; every other thought is then put among the sample points it
// is nearest in meaning to. Both are pure: vectors in, coordinates out.
import { UMAP } from "umap-js";
import { rng } from "@feed/shared/rng";

/** A point of the atlas: a thought of the sample, where UMAP put it, and its embedding. */
export interface AtlasPoint {
  id: string;
  x: number;
  y: number;
  vector: Float32Array;
}

/** How many thoughts UMAP is given. More than this are placed among them. */
export const ATLAS_SIZE = 2000;
/** A thought is placed among this many of the sample nearest to it. */
const AMONG = 5;

const dot = (a: Float32Array, b: Float32Array): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] as number) * (b[i] as number);
  return sum;
};

/**
 * Lays a sample out with UMAP, and fits the result into the square from -1 to 1. The same
 * sample and seed give the same sheet. Fewer than three thoughts are set in a row.
 */
export function fitAtlas(
  sample: readonly { id: string; vector: Float32Array }[],
  seed = 14,
): AtlasPoint[] {
  if (sample.length === 0) return [];
  let laid: number[][];
  if (sample.length < 4) laid = sample.map((_, i) => [i - (sample.length - 1) / 2, 0]);
  else {
    const random = rng(seed);
    const umap = new UMAP({
      nComponents: 2,
      nNeighbors: Math.min(15, sample.length - 1),
      minDist: 0.1,
      nEpochs: sample.length > 1000 ? 200 : 300,
      random: () => random.next(),
      // The vectors are of length one: nearness is their angle.
      distanceFn: (a, b) => {
        let sum = 0;
        for (let i = 0; i < a.length; i++) sum += (a[i] as number) * (b[i] as number);
        return 1 - sum;
      },
    });
    laid = umap.fit(sample.map((each) => Array.from(each.vector)));
  }
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of laid as [number, number][]) {
    [minX, maxX] = [Math.min(minX, x), Math.max(maxX, x)];
    [minY, maxY] = [Math.min(minY, y), Math.max(maxY, y)];
  }
  // One scale for both directions, so that the sheet is not stretched.
  const half = Math.max(maxX - minX, maxY - minY, 1e-9) / 2;
  const [midX, midY] = [(minX + maxX) / 2, (minY + maxY) / 2];
  return sample.map((each, i) => ({
    id: each.id,
    vector: each.vector,
    x: ((laid[i] as [number, number])[0] - midX) / half,
    y: ((laid[i] as [number, number])[1] - midY) / half,
  }));
}

/**
 * Where a thought goes on the sheet: among the few sample points nearest to it in meaning,
 * nearer to those it is more like. A thought of the sample is where the sample has it.
 */
export function place(atlas: readonly AtlasPoint[], vector: Float32Array): [x: number, y: number] {
  if (atlas.length === 0) return [0, 0];
  // The few nearest, kept in order as the sample is gone through once.
  const best: { near: number; point: AtlasPoint }[] = [];
  for (const point of atlas) {
    const near = dot(point.vector, vector);
    if (best.length < AMONG || near > (best.at(-1) as { near: number }).near) {
      let at = best.length;
      while (at > 0 && (best[at - 1] as { near: number }).near < near) at--;
      best.splice(at, 0, { near, point });
      if (best.length > AMONG) best.pop();
    }
  }
  const nearest = best[0] as { near: number; point: AtlasPoint };
  if (nearest.near > 0.9999) return [nearest.point.x, nearest.point.y];
  // Weighted by how much nearer each is than the farthest of the few.
  const floor = (best.at(-1) as { near: number }).near - 0.02;
  let [x, y, total] = [0, 0, 0];
  for (const { near, point } of best) {
    const weight = (near - floor) ** 2;
    x += point.x * weight;
    y += point.y * weight;
    total += weight;
  }
  return [x / total, y / total];
}

/** Coordinates as they are kept: three decimal places, which is finer than a point is drawn. */
export const kept = (n: number): number => Math.round(Math.max(-1, Math.min(1, n)) * 1000) / 1000;
