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
export function pressureOf(kind: PointerKind, reported: number, speed: number): number {
  if (kind === "pen" && reported > 0) return Math.min(1, reported);
  const light = Math.min(1, Math.max(0, speed) / 3);
  return 0.8 - 0.55 * light;
}
