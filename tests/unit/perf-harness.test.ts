// The performance harness's own rule (tests/perf/support/fling.ts): which gaps between frames
// are the browser withholding frames from an idle page, and which are the page's own doing.
import { describe, expect, it } from "vitest";
import { withheld } from "../perf/support/fling.ts";

describe("a gap between frames", () => {
  const frames = (...gaps: number[]) => {
    let at = 1000;
    return gaps.map((ms) => ({ at: (at += ms), ms }));
  };

  it("is the browser's when it is long and the page ran no long task in it", () => {
    expect(withheld(frames(4, 5, 1478, 4), [])).toBe(1);
    expect(withheld(frames(4, 100, 300), [{ at: 100, ms: 80 }])).toBe(2);
  });

  it("is the page's own when a long task of the page fell inside it, and is then counted against the budgets", () => {
    // The gap runs from 1,009 to 2,487; a task of 900 ms began at 1,100.
    expect(withheld(frames(4, 5, 1478, 4), [{ at: 1100, ms: 900 }])).toBe(0);
    // A task that only just reaches into the gap is still the page's.
    expect(withheld(frames(4, 5, 1478), [{ at: 900, ms: 120 }])).toBe(0);
  });

  it("is a slow frame, and no more, when it is short of a tenth of a second", () => {
    expect(withheld(frames(4, 99, 60, 17), [])).toBe(0);
  });
});
