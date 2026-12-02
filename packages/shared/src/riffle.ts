// The riffle (spec 11): a day drawn at random, the older the likelier. Pure, so that the
// app on the device and the API on the server draw the same thought for the same seed.
import { rng } from "./rng.ts";

/**
 * Which day, and which of its thoughts counting from the newest. A day's weight is its
 * thoughts times its age in years (and one). `days`: every date that has thoughts, with how many.
 */
export function drawDay(
  days: Iterable<readonly [date: string, count: number]>,
  seed: number,
  today: string,
): { day: string; index: number } | undefined {
  const sorted = [...days].sort(([a], [b]) => (a < b ? -1 : 1));
  const year = Number(today.slice(0, 4));
  const weights = sorted.map(
    ([day, count]) => count * (1 + Math.max(0, year - Number(day.slice(0, 4)))),
  );
  const whole = weights.reduce((sum, weight) => sum + weight, 0);
  if (whole === 0) return undefined;
  const r = rng(seed);
  let at = r.next() * whole;
  const drawn =
    sorted[
      Math.max(
        0,
        weights.findIndex((weight) => (at -= weight) < 0),
      )
    ] ?? sorted.at(-1);
  if (!drawn) return undefined;
  return { day: drawn[0], index: r.int(drawn[1]) };
}
