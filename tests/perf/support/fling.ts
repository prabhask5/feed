// A ten-second fling through the papers, measured in the page: what each frame cost, whether a month
// was ever in the window without its papers, the longest task, and what moved. And the frames of
// whatever else is done meanwhile.
import type { Page } from "@playwright/test";

export interface Fling {
  /** The browser's own beat when the page is at rest, which also falls between a fling's frames. */
  idleBeatMs: number;
  frames: number;
  p95Ms: number;
  maxMs: number;
  /** Frames in which a month was in the window and its papers were not. */
  blank: number;
  longestTaskMs: number;
  shift: number;
  /** What moved, as tag and class. */
  moved: string[];
  travelled: number;
  /**
   * How many times the measurement was taken again because the browser stopped giving the
   * page frames (see `withheld`). Recorded, so that it is seen if it becomes usual.
   */
  withheld: number;
}

/**
 * A gap between frames of a tenth of a second or more, in which the main thread ran no long task, is not a frame
 * that took long to make: it is the browser giving the page no frames. With the frame rate
 * uncapped (as these measures need, so that a frame's time is its cost) a page makes
 * thousands of frames a second, and now and then a raster task waits on the graphics process
 * for a second or more, using next to no processor (traced: 1,499 ms of waiting, 2.5 ms of
 * work; ARCHITECTURE.md § Outside programs). The page is idle throughout. Such a run is measured again. The gaps
 * seen run from a fifth of a second to twenty seconds; a frame the feed itself made slow, by
 * what it asks to be painted, would be slow on every run, and three runs in a row still fail.
 */
const WITHHELD_MS = 100;
export function withheld(
  frames: readonly { at: number; ms: number }[],
  longTasks: readonly { at: number; ms: number }[],
): number {
  return frames.filter(
    (frame) =>
      frame.ms >= WITHHELD_MS &&
      // No long task of the page's own inside the gap.
      !longTasks.some((task) => task.at + task.ms > frame.at - frame.ms && task.at < frame.at),
  ).length;
}

export async function measureFling(page: Page): Promise<Fling> {
  // Up to three times: a run in which the browser withheld frames says nothing of the feed.
  let again = 0;
  for (;;) {
    const fling = await measureOnce(page);
    if (fling.withheld === 0 || again === 2) {
      if (fling.dead)
        throw new Error(
          "Three times in a row the browser gave the page no frames: nothing was measured.",
        );
      return { ...fling, withheld: again + (fling.withheld ? 1 : 0) };
    }
    again++;
    // The page is opened again, and not asked to scroll back: on a hosted runner a page the
    // browser had stopped giving frames did not answer at all (\`evaluate\` waited out the
    // test's two and a half minutes). A reload is the browser's to do, not the page's.
    await page.reload({ timeout: 30_000 });
    await page.locator(".papers-sheet .tile").first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
  }
}

async function measureOnce(page: Page): Promise<Fling & { dead: boolean }> {
  // A page at rest is still given a frame now and then, at the browser's own idle beat. Those
  // beats also fall between the frames of a fling, and are not frames that took long to make.
  const beat = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const gaps: number[] = [];
        let last = performance.now();
        const step = (now: number) => {
          gaps.push(now - last);
          last = now;
          if (gaps.length < 40) requestAnimationFrame(step);
          else resolve(gaps.sort((a, b) => a - b)[20] as number);
        };
        requestAnimationFrame(step);
        // By the clock, should no frames come: a timer still runs when frames do not. (On a
        // hosted runner a fling once waited two and a half minutes for a frame.)
        setTimeout(() => resolve(-1), 5000);
      }),
  );
  const fling = await page.evaluate(
    () =>
      new Promise<{
        intervals: number[];
        frames: { at: number; ms: number }[];
        blank: number;
        longTasks: { at: number; ms: number }[];
        shift: number;
        travelled: number;
        moved: string[];
        dead: boolean;
      }>((resolve) => {
        const intervals: number[] = [];
        const frames: { at: number; ms: number }[] = [];
        const longTasks: { at: number; ms: number }[] = [];
        let shift = 0;
        const moved: string[] = [];
        const started = performance.now();
        let blank = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries())
            longTasks.push({ at: entry.startTime, ms: Math.round(entry.duration) });
        }).observe({ type: "longtask" });
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as (PerformanceEntry & {
            value: number;
            sources?: {
              node?: Node | null;
              previousRect?: DOMRectReadOnly;
              currentRect?: DOMRectReadOnly;
            }[];
          })[]) {
            shift += entry.value;
            for (const { node, previousRect, currentRect } of entry.sources ?? []) {
              const el = node instanceof Element ? node : node?.parentElement;
              if (!el || moved.length >= 8) continue;
              // What it was, how far it went, and when: enough to go looking.
              const by = Math.round((currentRect?.top ?? 0) - (previousRect?.top ?? 0));
              moved.push(
                `${el.tagName.toLowerCase()}.${el.className} by ${by}px at ${Math.round(entry.startTime - started)}ms (top ${Math.round(previousRect?.top ?? 0)})`,
              );
            }
          }
        }).observe({ type: "layout-shift" });
        let last = started;
        const scroll = document.querySelector(".papers-sheet [data-scroll]") as HTMLElement;
        const from = scroll.scrollTop;
        const step = (now: number) => {
          intervals.push(now - last);
          frames.push({ at: now, ms: now - last });
          // A fling: 9,000 pixels a second at first, easing to 2,000.
          const speed = 2000 + 7000 * Math.max(0, 1 - (now - started) / 6000);
          scroll.scrollBy(0, (speed * (now - last)) / 1000);
          last = now;
          const window = scroll.getBoundingClientRect();
          const empty = [...scroll.querySelectorAll(".tiles")].some((tiles) => {
            const box = tiles.getBoundingClientRect();
            return box.bottom > window.top && box.top < window.bottom && !tiles.firstElementChild;
          });
          if (empty) blank++;
          if (now - started < 10_000) requestAnimationFrame(step);
          else finish(false);
        };
        const finish = (dead: boolean) =>
          resolve({
            intervals: intervals.slice(1),
            frames: frames.slice(1),
            blank,
            longTasks,
            shift,
            travelled: scroll.scrollTop - from,
            moved,
            dead,
          });
        requestAnimationFrame(step);
        // By the clock, should the frames stop coming.
        setTimeout(() => finish(true), 16_000);
      }),
  );
  const made = fling.intervals.filter((ms) => Math.abs(ms - beat) > 2.5);
  const longTaskMs = fling.longTasks.map((task) => task.ms);
  const sorted = [...made].sort((a, b) => a - b);
  const dead = beat < 0 || fling.dead;
  return {
    dead,
    idleBeatMs: Number(beat.toFixed(1)),
    frames: sorted.length,
    p95Ms: Number((sorted[Math.floor(sorted.length * 0.95)] ?? 0).toFixed(1)),
    maxMs: Number((sorted.at(-1) ?? 0).toFixed(1)),
    blank: fling.blank,
    longestTaskMs: Math.max(0, ...longTaskMs),
    // No frames at rest, or a fling ended by the clock: withheld, whatever the frames say.
    withheld: dead ? 1 : withheld(fling.frames, fling.longTasks),
    shift: Number(fling.shift.toFixed(4)),
    moved: [...new Set(fling.moved)],
    travelled: Math.round(fling.travelled),
  };
}

/** The frames that the page makes while something is done. */
export async function measureFrames(
  page: Page,
  work: () => Promise<void>,
): Promise<{ p95Ms: number; maxMs: number; longestTaskMs: number }> {
  await page.evaluate(() => {
    const seen = { gaps: [] as number[], longest: 0, on: true };
    (window as unknown as { frames: typeof seen }).frames = seen;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) seen.longest = Math.max(seen.longest, entry.duration);
    }).observe({ type: "longtask" });
    let last = performance.now();
    const step = (now: number) => {
      // Only the frames in which something moves: between them the page is at rest.
      if (document.getAnimations().some((each) => each.playState === "running"))
        seen.gaps.push(now - last);
      last = now;
      if (seen.on) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  await work();
  return page.evaluate(() => {
    const seen = (window as unknown as { frames: { gaps: number[]; longest: number; on: boolean } })
      .frames;
    seen.on = false;
    const gaps = seen.gaps.sort((a, b) => a - b);
    return {
      p95Ms: Number((gaps[Math.floor(gaps.length * 0.95)] ?? 0).toFixed(1)),
      maxMs: Number((gaps.at(-1) ?? 0).toFixed(1)),
      longestTaskMs: Math.round(seen.longest),
    };
  });
}
