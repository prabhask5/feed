// A slip torn from a page, and the thread that strings thoughts together (spec 13).
import { rng } from "@feed/shared/rng";

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The outline of a torn slip, as a CSS `polygon()` for `clip-path`: straight along the top
 * and the left, ragged down the right and along the foot, where it was torn. It fits a box
 * of any size: the tear is a few pixels deep whatever the slip's length.
 */
export function tornEdge(seed: number, teeth = 9): string {
  const r = rng(seed);
  const points = ["0 0", "100% 0"];
  // Down the right-hand side: three steps in and out.
  for (let i = 1; i <= 3; i++)
    points.push(`calc(100% - ${r1(r.next() * 4)}px) ${r1((i / 4) * 100)}%`);
  // Along the foot, right to left.
  for (let i = teeth; i >= 0; i--)
    points.push(`${r1((i / teeth) * 100)}% calc(100% - ${r1(r.next() * 3.5)}px)`);
  return `polygon(${points.join(", ")})`;
}

/**
 * A length of thread, as path data in a box 8 wide and 100 long: it wanders a little from
 * side to side, as a pencilled line does, and is meant to be stretched to whatever it ties.
 */
export function threadString(seed: number, bends = 6): string {
  const r = rng(seed);
  let d = `M${r1(3 + r.next() * 2)} 0`;
  let x = 4;
  for (let i = 1; i <= bends; i++) {
    const y = (i / bends) * 100;
    const next = 2.2 + r.next() * 3.6;
    d += `C${r1(x + (r.next() - 0.5) * 3)} ${r1(y - 100 / bends / 1.5)} ${r1(next + (r.next() - 0.5) * 3)} ${r1(y - 100 / bends / 3)} ${r1(next)} ${r1(y)}`;
    x = next;
  }
  return d;
}
