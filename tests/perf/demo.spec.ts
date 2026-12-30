// The app on ten invented years, against its budgets (spec 17): a fling through the papers, every
// movement from one sheet to another, the check of the passcode, and search on 200,000 thoughts.
import { expect, test } from "@playwright/test";
import { back, paper, papers, press, stage, still, story, write } from "../support/app.ts";
import { budgets, measured } from "./support/budgets.ts";
import { measureFling, measureFrames } from "./support/fling.ts";

// The word on the Home Screen has been had: it would lie over what is pressed.
test.beforeEach(({ page }) =>
  page.addInitScript(() => sessionStorage.setItem("fd-install-hint", "1")),
);

test("a fling through ten years of papers", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/demo/papers");
  await expect(papers(page).locator(".month").nth(119)).toBeAttached({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  const fling = await measureFling(page);
  measured({
    scrollP95Ms: fling.p95Ms,
    scrollMaxMs: fling.maxMs,
    blankFrames: fling.blank,
    scrollLongestTaskMs: fling.longestTaskMs,
    scrollLayoutShift: fling.shift,
    scrollWithheld: fling.withheld,
  });
  expect(fling.travelled).toBeGreaterThan(30_000);
  expect(fling.blank).toBeLessThanOrEqual(budgets.frames.blankFrames);
  expect(fling.shift, `moved: ${fling.moved.join(", ")}`).toBeLessThanOrEqual(budgets.layout.cls);
  expect(fling.longestTaskMs).toBeLessThanOrEqual(budgets.frames.longTaskMs);
  expect(fling.p95Ms).toBeLessThanOrEqual(budgets.frames.scrollP95Ms);
  expect(fling.maxMs).toBeLessThanOrEqual(budgets.frames.scrollMaxMs);

  // What was scrolled past is let go of.
  const session = await page.context().newCDPSession(page);
  await session.send("HeapProfiler.collectGarbage");
  const { usedSize } = await session.send("Runtime.getHeapUsage");
  const heapAfterTenYearsMb = Math.round(usedSize / 1024 / 1024);
  measured({ heapAfterTenYearsMb });
  expect(heapAfterTenYearsMb).toBeLessThanOrEqual(budgets.memory.heapAfterTenYearsMb);
});

test("every movement from one sheet to another keeps its frames", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/demo");
  await expect(stage(page)).toHaveAttribute("data-sync", "done");
  // The years have come in, and nothing else is being done.
  await page.waitForTimeout(6000);
  const frames = await measureFrames(page, async () => {
    await write(page)
      .getByRole("button", { name: /^Paper/ })
      .click();
    await expect(paper(page)).toBeVisible();
    await still(page);
    await paper(page).locator("[data-story]").first().click();
    await expect(story(page)).toBeVisible();
    await still(page);
    await page.keyboard.press("Escape");
    await expect(paper(page)).toBeVisible();
    await still(page);
    await press(page, "paper", "Back page", "back");
    await press(page, "back", "Front page", "paper");
    await press(page, "paper", "Papers", "papers");
    await papers(page).locator(".tile").nth(4).click();
    await expect(paper(page)).toBeVisible();
    await still(page);
    await paper(page).locator(".beneath").click();
    await still(page);
    await press(page, "paper", "Write", "write");
    await expect(back(page)).toBeHidden();
  });
  measured({
    movementP95Ms: frames.p95Ms,
    movementMaxMs: frames.maxMs,
    movementLongestTaskMs: frames.longestTaskMs,
  });
  expect(frames.p95Ms).toBeLessThanOrEqual(budgets.frames.movementP95Ms);
  expect(frames.longestTaskMs).toBeLessThanOrEqual(budgets.frames.longTaskMs);
});

test("checking a passcode on the device: its time, and the main thread left free", async ({
  page,
}) => {
  await page.goto("/demo");
  await expect(stage(page)).toHaveAttribute("data-sync", "done");
  await page.waitForTimeout(4000);
  const checked = await page.evaluate(async () => {
    const worker = new Worker("/workers/lock.js");
    const ask = (message: object) =>
      new Promise<{ verifier?: string; ok?: boolean }>((resolve) => {
        worker.addEventListener("message", (event) => resolve(event.data), { once: true });
        worker.postMessage(message);
      });
    const { verifier } = await ask({ id: 1, kind: "make", passcode: "314159" });
    let longest = 0;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) longest = Math.max(longest, entry.duration);
    });
    observer.observe({ type: "longtask" });
    const times: number[] = [];
    let right = true;
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      right &&= (await ask({ id: 2 + i, kind: "check", passcode: "314159", verifier })).ok === true;
      times.push(performance.now() - start);
    }
    const wrong = (await ask({ id: 9, kind: "check", passcode: "314158", verifier })).ok;
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { verifier, right, wrong, slowest: Math.max(...times), longest };
  });
  measured({ unlockVerifyMs: Math.round(checked.slowest) });
  expect(checked.verifier).toMatch(/^\$argon2id\$v=19\$m=32768,t=2,p=1\$/);
  expect(checked.right).toBe(true);
  expect(checked.wrong).toBe(false);
  expect(checked.slowest).toBeLessThanOrEqual(budgets.timing.unlockVerifyMs);
  expect(checked.longest).toBeLessThanOrEqual(budgets.frames.longTaskMs);
});

test("search at every keystroke on 200,000 thoughts", async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto("/fonts/LICENSES.md");
  const found = await page.evaluate(async () => {
    const heard = <T>(worker: Worker, is: (data: T) => boolean) =>
      new Promise<T>((resolve) => {
        const hear = ({ data }: MessageEvent<T>) => {
          if (!is(data)) return;
          worker.removeEventListener("message", hear);
          resolve(data);
        };
        worker.addEventListener("message", hear);
      });
    // Forty invented years on the device, as after a first sync.
    const demo = new Worker("/workers/demo.js");
    const filled = heard<string>(demo, (data) => data === "all");
    demo.postMessage({ fill: "feed-large", today: "2026-06-30" });
    await filled;
    demo.terminate();

    const worker = new Worker("/workers/search.js");
    type Answer = { type: string; size: number; ms: number; total: number };
    const opened = heard<Answer>(worker, (data) => data.type === "ready");
    worker.postMessage({ type: "open", name: "feed-large" });
    const { size, ms: made } = await opened;
    // What an owner types, letter by letter: words, a phrase, a misspelling, filters.
    const typed = [
      "rain",
      "the walk home",
      '"in the',
      "thinkng",
      "coffee -rain in:2020",
      "is:night has:place",
      "#walk at:ky",
    ];
    const times: number[] = [];
    let longest = { text: "", ms: 0, total: 0 };
    let id = 0;
    for (const text of typed) {
      for (let end = 1; end <= text.length; end++) {
        const asked = text.slice(0, end);
        const answer = heard<Answer>(worker, (data) => data.type === "found");
        const began = performance.now();
        worker.postMessage({ type: "query", id: ++id, text: asked, limit: 40 });
        const { ms, total } = await answer;
        times.push(ms);
        // From the keystroke to the answer in hand, the way to the worker and back included.
        const round = performance.now() - began;
        if (round > longest.ms) longest = { text: asked, ms: round, total };
      }
    }
    times.sort((a, b) => a - b);
    worker.terminate();
    indexedDB.deleteDatabase("feed-large");
    return {
      size,
      made,
      keystrokes: times.length,
      median: times[Math.floor(times.length / 2)] as number,
      longest,
    };
  });
  measured({
    searchThoughts: found.size,
    searchKeystrokeMedianMs: Math.round(found.median * 10) / 10,
    searchKeystrokeMs: Math.round(found.longest.ms * 10) / 10,
    searchIndexMadeMs: Math.round(found.made),
  });
  expect(found.size).toBeGreaterThan(190_000);
  expect(found.keystrokes).toBeGreaterThan(60);
  // The slowest keystroke of all, there and back.
  expect(
    found.longest.ms,
    `"${found.longest.text}" (${found.longest.total} answers)`,
  ).toBeLessThanOrEqual(budgets.timing.searchKeystrokeMs);
});
