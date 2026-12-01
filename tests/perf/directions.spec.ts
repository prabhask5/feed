// The three directions against the speed budgets (spec 17), so that the owner chooses between
// looks that are all fast: time to cursor on a cold load with the processor slowed four
// times, and frames while the feed scrolls. The numbers are written to
// tests/test-results/perf-directions.json for the pull request.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { fromRoot } from "../support/paths.ts";

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  timing: { timeToCursorColdMs: number };
  frames: { longTaskMs: number };
};
const NOW = new Date("2026-11-30T21:30:00");
const results: Record<string, Record<string, number>> = {};

test.afterAll(() => {
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  writeFileSync(
    fromRoot("tests/test-results/perf-directions.json"),
    `${JSON.stringify(results, null, 2)}\n`,
  );
});

async function slowProcessor(page: Page, rate: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate });
}

for (const d of ["a", "b", "c"]) {
  test(`direction ${d}: time to cursor, cold, processor slowed 4×`, async ({ page }) => {
    await page.clock.setFixedTime(NOW);
    await slowProcessor(page, 4);
    await page.addInitScript(() => {
      // The first frame in which the composer has the cursor.
      const look = () => {
        if (document.activeElement?.id === "thought") {
          (window as unknown as { cursorAt: number }).cursorAt = performance.now();
        } else requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.goto(`/design/${d}/compose`);
    await expect(page.locator("#thought")).toBeFocused();
    const cursorAt = await page.evaluate(
      () => (window as unknown as { cursorAt: number }).cursorAt,
    );
    (results[d] ??= {}).timeToCursorMs = Math.round(cursorAt);
    expect(cursorAt).toBeLessThanOrEqual(budgets.timing.timeToCursorColdMs);
  });

  test(`direction ${d}: scrolling the feed`, async ({ page }) => {
    await page.clock.setFixedTime(NOW);
    await page.goto(`/design/${d}/feed`);
    await expect(page.locator(".day").nth(3)).toBeAttached();
    const frames = await page.evaluate(
      () =>
        new Promise<{ intervals: number[]; longTasks: number[]; days: number }>((resolve) => {
          const intervals: number[] = [];
          const longTasks: number[] = [];
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) longTasks.push(Math.round(entry.duration));
          }).observe({ type: "longtask" });
          let last = performance.now();
          const started = last;
          const step = (now: number) => {
            intervals.push(now - last);
            last = now;
            // A steady fling: about 2,400 pixels a second.
            window.scrollBy(0, 40);
            if (now - started < 6000) requestAnimationFrame(step);
            else
              resolve({
                intervals: intervals.slice(1),
                longTasks,
                days: document.querySelectorAll(".day").length,
              });
          };
          requestAnimationFrame(step);
        }),
    );
    const sorted = [...frames.intervals].sort((x, y) => x - y);
    const median = sorted[Math.floor(sorted.length / 2)] as number;
    const p95 = sorted[Math.floor(sorted.length * 0.95)] as number;
    const dropped = frames.intervals.filter((ms) => ms > median * 1.5).length;
    Object.assign((results[d] ??= {}), {
      scrollFrames: frames.intervals.length,
      scrollMedianMs: Number(median.toFixed(1)),
      scrollP95Ms: Number(p95.toFixed(1)),
      scrollDroppedFrames: dropped,
      scrollLongestTaskMs: Math.max(0, ...frames.longTasks),
      daysRendered: frames.days,
    });
    expect(frames.days).toBeGreaterThan(20);
    expect(Math.max(0, ...frames.longTasks)).toBeLessThanOrEqual(budgets.frames.longTaskMs);
    // The headless browser draws at 60 Hz, so this cannot yet show the 8.3 ms budget of a
    // 120 Hz screen. It shows that frames are not dropped: 19 in 20 arrive on the next beat.
    expect(p95).toBeLessThanOrEqual(median * 1.5);
    expect(dropped / frames.intervals.length).toBeLessThanOrEqual(0.02);
  });
}
