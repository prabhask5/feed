// The soak (spec 17): twenty minutes of mixed use of the journal in one page that is never
// reloaded (writing, flinging through the years, jumping about, opening thoughts and
// Settings) and the JavaScript heap, weighed after a collection every minute, is as it was
// at the start. A leak of anything kept for each thought written or each day drawn shows
// here and nowhere else.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import pg from "pg";
import { expect, test } from "@playwright/test";
import { JOURNAL_URL } from "../playwright.config.ts";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { fromRoot } from "../support/paths.ts";

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  memory: { soakGrowthMb: number };
  frames: { longTaskMs: number };
};
/** Twenty, as the budget is written. Fewer may be asked for when trying the test itself. */
const MINUTES = Number(process.env.FEED_SOAK_MINUTES ?? 20);
let db: pg.Client;

// No single action may wait longer than this: a page that stops answering fails here, with
// what it was showing, and not twenty minutes later.
test.use({ baseURL: JOURNAL_URL, actionTimeout: 20_000 });
test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: JOURNAL_URL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  // Ten years of invented thoughts to move through: three a day.
  await db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade");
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
    localStorage.setItem("fd-install-hint", "1");
    const seen = { longest: 0 };
    (window as unknown as { seen: typeof seen }).seen = seen;
    addEventListener("load", () =>
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          seen.longest = Math.max(seen.longest, entry.duration);
      }).observe({ type: "longtask" }),
    );
  });
  await signIn(page);
  await page.goto("/");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 120_000,
  });
  const field = page.getByLabel("what’s on your mind");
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
      // Write a thought.
      await field.fill(`Soak ${++written}: written while the heap is watched.`);
      await field.press("ControlOrMeta+Enter");
      await expect(page.locator(".days .thought", { hasText: `Soak ${written}:` })).toBeVisible();
      // Fling down through the years, and come back.
      await page.evaluate(async () => {
        for (let i = 0; i < 60; i++) {
          scrollBy(0, innerHeight * 3);
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
      });
      // Jump with the ruler: ten pages back, then home.
      const ruler = page.getByRole("slider", { name: "Move through time" });
      await ruler.focus();
      for (let i = 0; i < 10; i++) await page.keyboard.press("PageDown");
      await page.waitForTimeout(200);
      await page.keyboard.press("Home");
      await page.evaluate(() => scrollTo(0, 0));
      await expect(field).toBeVisible();
      // Open a thought and close it; open Settings and close it.
      if (cycles % 2 === 0) {
        await page
          .locator(".days .thought")
          .first()
          .getByRole("link", { name: "Open this thought" })
          .click();
        const sheet = page.getByRole("dialog", { name: "A thought" });
        await expect(sheet).toBeVisible();
        await sheet.getByRole("button", { name: "close" }).click();
        await expect(sheet).toHaveCount(0);
      } else {
        await page.getByRole("button", { name: "settings" }).click();
        const settings = page.getByRole("dialog", { name: "Settings" });
        await expect(settings).toBeVisible();
        await settings.getByRole("button", { name: "close" }).click();
        await expect(settings).toHaveCount(0);
      }
      await field.focus();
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
  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(
    file,
    `${JSON.stringify({ ...before, ...results, soakHeapMb: heap.map((mb) => Math.round(mb)) }, null, 2)}\n`,
  );

  expect(written).toBeGreaterThan(MINUTES * 4);
  expect(
    results.soakGrowthMb,
    `heap by the minute: ${heap.map((mb) => mb.toFixed(1)).join(", ")}`,
  ).toBeLessThanOrEqual(budgets.memory.soakGrowthMb);
});
