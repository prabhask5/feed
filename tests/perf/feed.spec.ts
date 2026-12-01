// The feed against the budgets of spec 17, on the large archive: forty years and 200,000
// thoughts. Chromium runs with its frame rate uncapped, so the time between two frames is the
// time a frame took to make. The clock is left alone: a faked one runs animation frames from
// timers, which is not how a browser draws. The numbers go to tests/test-results/perf.json;
// `pnpm perf` prints them against budgets.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { fromRoot } from "../support/paths.ts";

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  timing: { timeToCursorColdMs: number; timeToCursorWarmMs: number };
  frames: { scrollP95Ms: number; scrollMaxMs: number; blankFrames: number; longTaskMs: number };
  memory: { heapAfterTenYearsMb: number };
  layout: { cls: number };
};
const FEED = "/demo?archive=large";
const results: Record<string, number> = {};

// Each test adds what it measured to the file; `pnpm perf` starts from an empty one.
test.afterEach(() => {
  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(file, `${JSON.stringify({ ...before, ...results }, null, 2)}\n`);
});

async function slowProcessor(page: Page, rate: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate });
}

/** Notes, before any script of the page runs, the first frame in which the composer has the cursor. */
const watchCursor = (page: Page) =>
  page.addInitScript(() => {
    const look = () => {
      if (document.activeElement?.id === "thought") {
        (window as unknown as { cursorAt: number }).cursorAt = performance.now();
      } else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
const cursorAt = (page: Page) =>
  page.evaluate(() => (window as unknown as { cursorAt: number }).cursorAt);

test("time to cursor with the processor slowed four times: a first visit, and a launch from the device", async ({
  page,
  context,
}) => {
  await slowProcessor(page, 4);
  await watchCursor(page);
  await page.goto(FEED);
  await expect(page.locator("#thought")).toBeFocused();
  results.timeToCursorColdMs = Math.round(await cursorAt(page));
  expect(results.timeToCursorColdMs).toBeLessThanOrEqual(budgets.timing.timeToCursorColdMs);

  // A launch from the Home Screen: nothing in memory, everything on the device.
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      {
        timeout: 30_000,
      },
    )
    .toBe("activated");
  await page.close();
  await context.setOffline(true);
  const launched = await context.newPage();
  await slowProcessor(launched, 4);
  await watchCursor(launched);
  await launched.goto(FEED);
  await expect(launched.locator("#thought")).toBeFocused();
  results.timeToCursorLaunchMs = Math.round(await cursorAt(launched));
  expect(results.timeToCursorLaunchMs).toBeLessThanOrEqual(budgets.timing.timeToCursorColdMs);
});

test("the first page of 200,000 thoughts is on screen at once, and the whole feed is measured", async ({
  page,
}) => {
  await page.goto(FEED);
  await expect(page.locator(".day").first()).toBeVisible();
  results.firstDayMs = Math.round(await page.evaluate(() => performance.now()));
  // The ruler's last year stops moving when the worker has measured every day.
  const lastTick = () =>
    page
      .locator(".scrubber-tick")
      .last()
      .evaluate((el) => (el as HTMLElement).style.getPropertyValue("--at"));
  let before = "";
  let same = 0;
  await expect
    .poll(
      async () => {
        const now = await lastTick();
        same = now === before ? same + 1 : 0;
        before = now;
        return same;
      },
      { timeout: 90_000, intervals: [500] },
    )
    .toBeGreaterThanOrEqual(3);
  results.feedMeasuredMs = Math.round(await page.evaluate(() => performance.now()));
  // The last year of forty is reachable: the feed is far taller than a browser's tallest element.
  await page.getByRole("slider", { name: "Move through time" }).focus();
  await page.keyboard.press("End");
  await expect
    .poll(() =>
      page
        .locator(".days [data-day]")
        .last()
        .evaluate((el) => (el as HTMLElement).dataset.day?.slice(0, 4)),
    )
    .toMatch(/198[67]/);
  expect(results.firstDayMs).toBeLessThanOrEqual(1000);
});

test("a ten-second fling: frames, blank frames, long tasks and layout shift", async ({ page }) => {
  await page.goto(FEED);
  await expect(page.locator(".day").first()).toBeVisible();
  await page.waitForTimeout(1500);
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
      }>((resolve) => {
        const intervals: number[] = [];
        const longTasks: number[] = [];
        let shift = 0;
        let blank = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) longTasks.push(Math.round(entry.duration));
        }).observe({ type: "longtask" });
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as (PerformanceEntry & { value: number })[])
            shift += entry.value;
        }).observe({ type: "layout-shift" });
        const started = performance.now();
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
          if (!feed || !shown || shown.top > Math.max(0, feed.top) || shown.bottom < innerHeight)
            blank++;
          if (now - started < 10_000) requestAnimationFrame(step);
          else
            resolve({
              intervals: intervals.slice(1),
              blank,
              longTasks,
              shift,
              travelled: scrollY - from,
            });
        };
        requestAnimationFrame(step);
      }),
  );
  const made = fling.intervals.filter((ms) => Math.abs(ms - beat) > 2.5);
  const sorted = [...made].sort((a, b) => a - b);
  results.idleBeatMs = Number(beat.toFixed(1));
  Object.assign(results, {
    scrollFrames: sorted.length,
    scrollP95Ms: Number((sorted[Math.floor(sorted.length * 0.95)] as number).toFixed(1)),
    scrollMaxMs: Number((sorted.at(-1) as number).toFixed(1)),
    blankFrames: fling.blank,
    scrollLongestTaskMs: Math.max(0, ...fling.longTasks),
    scrollLayoutShift: Number(fling.shift.toFixed(4)),
    scrollTravelledPx: Math.round(fling.travelled),
  });
  // It really was a fling: about forty thousand pixels, a little less on a slow machine.
  expect(fling.travelled).toBeGreaterThan(30_000);
  expect(results.blankFrames).toBeLessThanOrEqual(budgets.frames.blankFrames);
  expect(results.scrollLongestTaskMs).toBeLessThanOrEqual(budgets.frames.longTaskMs);
  expect(results.scrollLayoutShift).toBeLessThanOrEqual(budgets.layout.cls);
  expect(results.scrollP95Ms).toBeLessThanOrEqual(budgets.frames.scrollP95Ms);
  expect(results.scrollMaxMs).toBeLessThanOrEqual(budgets.frames.scrollMaxMs);
});

test("memory after scrolling through ten years", async ({ page }) => {
  await page.goto(FEED);
  await expect(page.locator(".day").first()).toBeVisible();
  await page.getByRole("slider", { name: "Move through time" }).focus();
  // Ten years back, a screen at a time for a stretch of each year, so that days are really drawn.
  for (let year = 0; year < 10; year++) {
    await page.keyboard.press("PageDown");
    for (let i = 0; i < 40; i++) {
      await page.evaluate(() => scrollBy(0, innerHeight));
      await page.waitForTimeout(16);
    }
  }
  const session = await page.context().newCDPSession(page);
  await session.send("HeapProfiler.collectGarbage");
  const { usedSize } = await session.send("Runtime.getHeapUsage");
  results.heapAfterTenYearsMb = Math.round(usedSize / 1024 / 1024);
  expect(results.heapAfterTenYearsMb).toBeLessThanOrEqual(budgets.memory.heapAfterTenYearsMb);
});
