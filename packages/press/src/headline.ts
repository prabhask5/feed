// How large a thought is set, which depends only on how long it is.

/** The sizes a headline can have, in pixels, each up to a number of letters. */
export const HEADLINES = [
  { upTo: 24, size: 52 },
  { upTo: 62, size: 42 },
  { upTo: 100, size: 34 },
  { upTo: 180, size: 28 },
] as const;

/** While it is still being written, a thought too long for a headline is set at this size. */
const LONG = 23;

export function headlineSize(letters: number): number {
  return HEADLINES.find(({ upTo }) => letters <= upTo)?.size ?? LONG;
}

/**
 * A thought as a headline and a story under it. Up to 180 letters it is all headline. Past that
 * its first sentence is the headline if it has 12 to 140 letters, and otherwise it is all story.
 */
export function splitThought(text: string): { headline: string; story: string } {
  const last = HEADLINES[HEADLINES.length - 1] as (typeof HEADLINES)[number];
  if (text.length <= last.upTo) return { headline: text, story: "" };
  const first = /^.{12,140}?[.!?…](?=\s)/.exec(text)?.[0];
  return first
    ? { headline: first, story: text.slice(first.length).trim() }
    : { headline: "", story: text };
}
