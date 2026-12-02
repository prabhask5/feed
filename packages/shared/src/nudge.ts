// The day's one nudge (spec 13): whether it is time for it. The moment is random within the
// window the owner chose, and the same however often it is asked for, so that a server that
// restarts does not choose again.
import { mix, rng } from "./rng.ts";
import { wallTime } from "./time.ts";

/** What the owner chose. Hours are on the clock of `nudge_tz`; day 0 is Monday. */
export interface NudgeSettings {
  nudges: boolean;
  nudge_from: number;
  nudge_to: number;
  nudge_days: readonly number[];
  nudge_tz: string;
}

/** What a nudge says. Never a word of a thought: it passes through a push service. */
export const NUDGE_TEXT = "A blank page is waiting.";

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The minute of the day a date's nudge comes at: somewhere in the window, by the date and a seed. */
export function nudgeMinute(date: string, from: number, to: number, seed: string): number {
  const span = Math.max(1, (to - from) * 60);
  return from * 60 + rng(mix(hash(date), hash(seed))).int(span);
}

/**
 * Whether a nudge is to be sent now. `sentOn`: the date of the last one. The answer names
 * today's date where the owner is, which is what is kept once it is sent.
 * Never outside the window: a server that was away at the moment and comes back after the
 * window has closed sends nothing that day.
 */
export function nudgeDue(
  settings: NudgeSettings,
  now: number,
  sentOn: string | null,
  seed: string,
): { due: boolean; date: string } {
  const { date, minutes } = wallTime(now, settings.nudge_tz);
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const due =
    settings.nudges &&
    sentOn !== date &&
    settings.nudge_days.includes(weekday) &&
    settings.nudge_from < settings.nudge_to &&
    minutes >= nudgeMinute(date, settings.nudge_from, settings.nudge_to, seed) &&
    minutes < settings.nudge_to * 60;
  return { due, date };
}
