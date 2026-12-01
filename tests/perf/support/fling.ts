// A ten-second fling down the feed, measured in the page: what each frame cost, whether the
// window ever showed paper where the feed should be, the longest task, and what moved.
import type { Page } from "@playwright/test";

export interface Fling {
  /** The browser's own beat when the page is at rest, which also falls between a fling's frames. */
  idleBeatMs: number;
  frames: number;
  p95Ms: number;
  maxMs: number;
  /** Frames in which the window was not covered by rows, or showed a thought not yet read. */
  blank: number;
  longestTaskMs: number;
  shift: number;
  /** What moved, as tag and class. */
  moved: string[];
  travelled: number;
}

export async function measureFling(page: Page): Promise<Fling> {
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
      }),
  );
  const fling = await page.evaluate(
    () =>
      new Promise<{
        intervals: number[];
        blank: number;
        longTasks: number[];
        shift: number;
        travelled: number;
        moved: string[];
      }>((resolve) => {
        const intervals: number[] = [];
        const longTasks: number[] = [];
        let shift = 0;
        const moved: string[] = [];
        const started = performance.now();
        let blank = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) longTasks.push(Math.round(entry.duration));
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
        const from = scrollY;
        const step = (now: number) => {
          intervals.push(now - last);
          // A fling: 9,000 pixels a second at first, easing to 2,000.
          const speed = 2000 + 7000 * Math.max(0, 1 - (now - started) / 6000);
          scrollBy(0, (speed * (now - last)) / 1000);
          last = now;
          // Blank: paper in the window where the feed should be.
          const feed = document.querySelector(".days")?.getBoundingClientRect();
          const shown = document.querySelector(".days-window")?.getBoundingClientRect();
          const covered =
            feed && shown && shown.top <= Math.max(0, feed.top) && shown.bottom >= innerHeight;
          // And no thought in the window still waiting to be read from the device.
          const waiting = [...document.querySelectorAll(".thought-waiting")].some((el) => {
            const box = el.getBoundingClientRect();
            return box.bottom > 0 && box.top < innerHeight;
          });
          if (!covered || waiting) blank++;
          if (now - started < 10_000) requestAnimationFrame(step);
          else
            resolve({
              intervals: intervals.slice(1),
              blank,
              longTasks,
              shift,
              travelled: scrollY - from,
              moved,
            });
        };
        requestAnimationFrame(step);
      }),
  );
  const made = fling.intervals.filter((ms) => Math.abs(ms - beat) > 2.5);
  const sorted = [...made].sort((a, b) => a - b);
  return {
    idleBeatMs: Number(beat.toFixed(1)),
    frames: sorted.length,
    p95Ms: Number((sorted[Math.floor(sorted.length * 0.95)] as number).toFixed(1)),
    maxMs: Number((sorted.at(-1) as number).toFixed(1)),
    blank: fling.blank,
    longestTaskMs: Math.max(0, ...fling.longTasks),
    shift: Number(fling.shift.toFixed(4)),
    moved: [...new Set(fling.moved)],
    travelled: Math.round(fling.travelled),
  };
}
