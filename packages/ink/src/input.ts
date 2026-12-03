// What the pad makes of a pointer (spec 09): which pointers draw, and how hard they press.
// A pen draws and says how hard. A finger draws too, with a pressure made up from how fast it
// moves, until a pen has been seen: from then on a finger is a resting palm, and only moves
// the sheet (two fingers pan and zoom).

export type PointerKind = "pen" | "touch" | "mouse";

export class InputFilter {
  /** A pen has drawn in this session. */
  private pen = false;

  /** Whether a pointer that has just come down begins a stroke. `fingers`: how many touches are down, this one included. */
  draws(kind: PointerKind, fingers = 1): boolean {
    if (kind === "pen") {
      this.pen = true;
      return true;
    }
    if (kind === "mouse") return true;
    return !this.pen && fingers === 1;
  }

  get penSeen(): boolean {
    return this.pen;
  }
}

/**
 * How hard a point is pressed, 0 to 1. A pen that reports pressure is believed. Anything
 * else is given a pressure from its speed, in sketch units a millisecond: slow is firm,
 * fast is light, as a pencil is in a hand.
 */
/** How far a pen leans from upright, in degrees, from the two leans a pointer reports. */
export const tiltOf = (tiltX: number, tiltY: number) =>
  Math.min(90, Math.hypot(tiltX || 0, tiltY || 0));

export function pressureOf(kind: PointerKind, reported: number, speed: number, tilt = 0): number {
  // A pen held low draws with its side, and broader: up to half as much again, from twenty
  // degrees off upright to seventy. The lean is kept as part of the pressure, so a sketch
  // is written down as it always was.
  if (kind === "pen" && reported > 0)
    return Math.min(1, reported * (1 + 0.5 * Math.min(1, Math.max(0, (tilt - 20) / 50))));
  const light = Math.min(1, Math.max(0, speed) / 3);
  return 0.8 - 0.55 * light;
}
