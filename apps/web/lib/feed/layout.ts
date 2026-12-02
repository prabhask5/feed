// How tall things in the feed are, worked out from text and width alone. A thought's height is
// a pure function of its words, the width of the page and the widths of the reading face's
// characters, so it is known for a thought that has never been on screen (spec 07, 17).
// These numbers mirror the feed's stylesheet; the browser's own measure of a rendered day
// replaces the estimate, and a test holds the two together.
import { type Thought } from "@feed/shared";
import metrics from "./metrics.json" with { type: "json" };

const ADVANCES = metrics.advances as Record<string, number>;

/** The sizes the stylesheet sets, in CSS pixels. */
export const SIZES = {
  /** 1.09rem at a 16-pixel root. */
  reading: 17.44,
  line: 27,
  /** The charcoal mark's column, left of a thought's text. */
  markColumn: 17.6,
  /** Under the text: the stamp's row. */
  foot: 29,
  /** A doodle is taller than the stamp it sits beside. */
  doodleFoot: 50,
  /** A sketch and the space beneath it. */
  sketch: 208,
  thoughtGap: 32,
  /** Above a day: room for its postmark. Then the heading and the space below it. */
  dayTop: 68,
  dayHead: 99,
  /** Between the last thought of a day and the room kept above the next. */
  dayGap: 27,
  month: 89,
  gap: 81,
  yearTitle: 855,
} as const;

const width = (text: string): number => {
  let total = 0;
  for (const char of text) total += ADVANCES[char] ?? metrics.fallback;
  return (total * SIZES.reading) / 1000;
};
const SPACE = width(" ");

/** How many lines a paragraph-broken text takes at a width, wrapped as the browser wraps it. */
export function lineCount(text: string, available: number): number {
  let lines = 0;
  for (const paragraph of text.split("\n")) {
    let used = 0;
    lines++;
    for (const word of paragraph.split(" ")) {
      const w = width(word);
      if (used > 0 && used + SPACE + w > available) {
        lines++;
        used = w;
      } else {
        used += (used > 0 ? SPACE : 0) + w;
      }
      // A word wider than the line breaks inside itself.
      while (used > available) {
        lines++;
        used -= available;
      }
    }
  }
  return lines;
}

/** Whether a thought has a doodle beside its stamp: one in three, by the hash of its id. */
const hasDoodle = (seed: number): boolean => seed % 3 === 0;

export function thoughtHeight(thought: Thought, seed: number, pageWidth: number): number {
  const text = thought.body
    ? lineCount(thought.body, pageWidth - SIZES.markColumn) * SIZES.line
    : 0;
  return (
    text +
    (thought.replyTo ? SIZES.line : 0) +
    // The card it was written under is a line too.
    (thought.promptId ? SIZES.line : 0) +
    (thought.sketchId ? SIZES.sketch : 0) +
    (hasDoodle(seed) ? SIZES.doodleFoot : SIZES.foot) +
    SIZES.thoughtGap
  );
}

/** The heading of a day, with the space that parts it from the day above. */
export const HEAD_HEIGHT = SIZES.dayGap + SIZES.dayTop + SIZES.dayHead;

/** A guess at a thought's height before it has been read. */
export const ROUGH_THOUGHT = 156;
