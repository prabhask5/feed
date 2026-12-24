// The soak (spec 17): twenty minutes of mixed use of the journal in one page that is never
// reloaded (printing, opening the paper and a story, flinging through the years, the back page and the
// settings) and the JavaScript heap, weighed after a collection every minute, is as it was
// at the start. A leak of anything kept for each thought written or each day drawn shows
// here and nowhere else.
import type pg from "pg";
import { expect, test } from "@playwright/test";
import { budgets, measured } from "../perf/support/budgets.ts";
import { JOURNAL_URL } from "../playwright.config.ts";
import {
  emptyJournal,
  field,
  inStep,
  open,
  paper,
  papers,
  press,
  print,
  settings,
  still,
  story,
  toPaper,
} from "../support/app.ts";

/** Twenty, as the budget is written. Fewer may be asked for when trying the test itself. */
const MINUTES = Number(process.env.FEED_SOAK_MINUTES ?? 20);
let db: pg.Client;

// No single action may wait longer than this: a page that stops answering fails here, with
// what it was showing, and not twenty minutes later.
test.use({ baseURL: JOURNAL_URL, actionTimeout: 20_000 });
test.beforeAll(async ({ playwright }) => {
  db = await emptyJournal(playwright, JOURNAL_URL);
  // Ten years of invented thoughts to move through: three a day.
  await db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz)
     select gen_random_uuid(), (select id from auth.users where email = 'owner@feed.local'),
            'Thought ' || g || ' of the soak, long enough to wrap onto a second line on a phone. #soak',
            now() - (g * 480 || ' minutes')::interval, 'Europe/Lisbon'
     from generate_series(1, 11000) g`,
  );
});
test.afterAll(async () => {
  await db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade");
  await db.end();
});

test(`${MINUTES} minutes of mixed use: the heap is as it was at the start`, async ({ page }) => {
  test.setTimeout((MINUTES + 5) * 60_000);
  await page.addInitScript(() => {
    const seen = { longest: 0 };
    (window as unknown as { seen: typeof seen }).seen = seen;
    addEventListener("load", () =>
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          seen.longest = Math.max(seen.longest, entry.duration);
      }).observe({ type: "longtask" }),
    );
  });
  await open(page);
  // The papers have come in, and the first time on a device ends on the paper.
  await page.goto("/");
  await inStep(page);
  await still(page);
  const session = await page.context().newCDPSession(page);
  const weigh = async () => {
    await session.send("HeapProfiler.collectGarbage");
    return (await session.send("Runtime.getHeapUsage")).usedSize / 1024 / 1024;
  };

  const heap: number[] = [];
  let [written, cycles] = [0, 0];
  const began = Date.now();
  while (Date.now() - began < MINUTES * 60_000) {
    const minute = Date.now();
    // A minute of use, in rounds of a few seconds each.
    while (Date.now() - minute < 60_000) {
      cycles++;
      await print(page, `Soak ${++written}: written while the heap is watched.`);
      await toPaper(page);
      await expect(paper(page).locator(".lead")).toContainText(`Soak ${written}:`);
      await paper(page).locator("[data-story]").first().click();
      await expect(story(page)).toBeVisible();
      await still(page);
      await page.keyboard.press("Escape");
      await expect(paper(page)).toBeVisible();
      await still(page);
      // Through the years and back, and into one of them.
      await press(page, "paper", "Papers", "papers");
      await papers(page)
        .locator("[data-scroll]")
        .evaluate(async (scroll) => {
          for (let i = 0; i < 60; i++) {
            scroll.scrollBy(0, innerHeight * 2);
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          scroll.scrollTo(0, 0);
        });
      if (cycles % 2 === 0) {
        await papers(page).getByRole("searchbox").fill("soak");
        await expect(papers(page).locator(".hit").first()).toBeVisible();
        await papers(page).getByRole("searchbox").fill("");
      } else {
        await papers(page).getByRole("button", { name: "Settings" }).click();
        await expect(settings(page)).toBeVisible();
        await still(page);
        await settings(page).getByRole("button", { name: "Papers" }).click();
        await expect(papers(page)).toBeVisible();
        await still(page);
      }
      await press(page, "papers", "Back page", "back");
      await press(page, "back", "Write", "write");
      await expect(field(page)).toBeFocused();
    }
    heap.push(await weigh());
  }
  const middle = (values: number[]) =>
    [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] as number;
  // The first minutes fill what is rightly kept (the days drawn, the workers' answers); after
  // that it should hold. Compared: the minutes after the second, and the last few.
  const early = middle(heap.slice(1, Math.max(2, Math.ceil(heap.length / 4) + 1)));
  const late = middle(heap.slice(-Math.max(1, Math.ceil(heap.length / 4))));
  const results = {
    soakMinutes: MINUTES,
    soakThoughtsWritten: written,
    soakHeapEarlyMb: Math.round(early * 10) / 10,
    soakHeapLateMb: Math.round(late * 10) / 10,
    soakGrowthMb: Math.round((late - early) * 10) / 10,
    soakLongestTaskMs: Math.round(
      await page.evaluate(() => (window as unknown as { seen: { longest: number } }).seen.longest),
    ),
  };
  measured(results);

  expect(written).toBeGreaterThan(MINUTES * 4);
  expect(
    results.soakGrowthMb,
    `heap by the minute: ${heap.map((mb) => mb.toFixed(1)).join(", ")}`,
  ).toBeLessThanOrEqual(budgets.memory.soakGrowthMb);
});
