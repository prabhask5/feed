// What makes a thought a scrap of paper: its torn or deckled edges, and what holds it to the
// page. Everything is chosen and shaped by a seed, so a thought always wears the same things.
import { rng } from "@feed/shared/rng";
import { n, smooth, straight, type Point } from "./geometry.ts";
import { curve, line } from "./stroke.ts";

export interface EdgeDepths {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

/**
 * A CSS `polygon()` for `clip-path`: the outline of a scrap whose named edges are torn to the
 * given depth in pixels. It is written in percentages plus pixels, so it fits any size.
 */
export function tornEdges(seed: number, depths: EdgeDepths, teeth = 22): string {
  const r = rng(seed);
  const points: string[] = [];
  const edge = (depth: number, at: (t: number, inset: number) => string) => {
    if (depth <= 0) return;
    let inset = depth * r.next();
    for (let i = 1; i < teeth; i++) {
      inset = Math.max(0, Math.min(depth, inset + (r.next() - 0.5) * depth * 1.2));
      points.push(at((i + (r.next() - 0.5) * 0.6) / teeth, inset));
    }
  };
  const pc = (t: number) => `${n(t * 100)}%`;
  const px = (v: number) => `${n(v)}px`;
  const far = (v: number) => `calc(100% - ${n(v)}px)`;
  points.push("0 0");
  edge(depths.top ?? 0, (t, inset) => `${pc(t)} ${px(inset)}`);
  points.push("100% 0");
  edge(depths.right ?? 0, (t, inset) => `${far(inset)} ${pc(t)}`);
  points.push("100% 100%");
  edge(depths.bottom ?? 0, (t, inset) => `${pc(1 - t)} ${far(inset)}`);
  points.push("0 100%");
  edge(depths.left ?? 0, (t, inset) => `${px(inset)} ${pc(1 - t)}`);
  return `polygon(${points.join(",")})`;
}

/** A strip of tape `width` × `height`: a filled shape with torn ends. */
export function tape(width: number, height: number, seed: number): string {
  const r = rng(seed);
  const end = (x: number, inward: number): Point[] =>
    Array.from({ length: 6 }, (_, i): Point => [
      x + (i % 2 ? inward * (1.5 + r.next() * 2.5) : r.next() * inward),
      (height * i) / 5,
    ]);
  return straight([...end(0, 1), ...end(width, -1).reverse()], true);
}

/** A paper clip, 22 wide and 58 tall: one bent wire. Stroke it. */
export function paperClip(seed: number): string {
  return curve(
    [
      [15, 20],
      [15, 46],
      [11, 52],
      [7, 46],
      [7, 10],
      [12, 3],
      [17, 10],
      [17, 40],
      [14, 44],
      [11, 40],
      [11, 16],
    ],
    { seed, tool: "ink", roughness: 0.25 },
  );
}

/** A pin's shadow line, from its head at the origin. Stroke it. */
export function pinShadow(seed: number): string {
  return line([2, 3], [9, 13], { seed, tool: "pencil", passes: 1, roughness: 0.3 });
}

/** A staple `width` long: the wire and its two bent ends. Stroke it. */
export function staple(width: number, seed: number): string {
  return (
    line([0, 0], [width, 0.5], { seed, tool: "ink", roughness: 0.2 }) +
    line([0, 0], [0.5, 2.5], { seed: seed + 1, tool: "ink", roughness: 0.1 }) +
    line([width, 0.5], [width - 0.5, 3], { seed: seed + 2, tool: "ink", roughness: 0.1 })
  );
}

/** A deckled blob: the soft irregular outline of a wash or a stain, filled. */
export function blob(cx: number, cy: number, rx: number, ry: number, seed: number): string {
  const r = rng(seed);
  const points = Array.from({ length: 11 }, (_, i): Point => {
    const a = (i / 11) * Math.PI * 2;
    const k = 0.78 + r.next() * 0.34;
    return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
  });
  return smooth(points, true);
}

export const ATTACHMENTS = ["tape", "clip", "pin", "corners", "staple", "none"] as const;
export type Attachment = (typeof ATTACHMENTS)[number];

export interface Wear {
  attachment: Attachment;
  /** Rotation of the scrap on the page, in degrees, within ±1.5. */
  tilt: number;
  /** Which of a direction's variants (stock, tape pattern, ink) the scrap gets: 0 to 1. */
  variant: number;
  /** Where along the top edge the attachment sits: 0 to 1. */
  at: number;
  seed: number;
}

/** What a thought wears, from the hash of its id. Always the same for the same seed. */
export function wear(seed: number, attachments: readonly Attachment[] = ATTACHMENTS): Wear {
  const r = rng(seed);
  return {
    attachment: r.pick(attachments),
    tilt: Math.round((r.next() * 3 - 1.5) * 10) / 10,
    variant: r.next(),
    at: 0.15 + r.next() * 0.7,
    seed,
  };
}
