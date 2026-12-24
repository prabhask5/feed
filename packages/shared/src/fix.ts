// A fix on where the device is, and the thoughts stamped just before one arrived (spec 10).
// A fix is good for ten minutes. A thought stamped with none is completed by a fix that
// arrives within thirty seconds of its being printed, and by no later one.

/** How old a fix may be and still be where the owner is. */
export const FIX_MAX_AGE_MS = 10 * 60_000;
/** How long the device waits for one fix. */
export const FIX_TIMEOUT_MS = 5000;
/** How long after its stamp a thought may still be given the place of a fix. */
export const LATE_FIX_MS = 30_000;

export interface Fix {
  lat: number;
  lng: number;
  /** Metres, when the device says. */
  accuracy_m: number | null;
  /** When it was taken, in epoch milliseconds. */
  at: number;
}

export const freshFix = <T extends { at: number }>(fix: T | undefined, now: number): fix is T =>
  fix !== undefined && now - fix.at <= FIX_MAX_AGE_MS && fix.at <= now + 1000;

/** The thoughts stamped with no fix, waiting for one. */
export class LateFixes {
  private waiting: { id: string; at: number }[] = [];

  /** A thought was stamped at `at` with no fix. */
  stamped(id: string, at: number): void {
    this.waiting.push({ id, at });
  }

  /**
   * A fix was in hand at `at`: the thoughts it completes. None of those waiting is asked
   * about again, since a later fix would be later still.
   */
  arrived(at: number): string[] {
    const completed = this.waiting.filter((w) => at >= w.at && at - w.at <= LATE_FIX_MS);
    this.waiting = [];
    return completed.map((w) => w.id);
  }

  get count(): number {
    return this.waiting.length;
  }
}
