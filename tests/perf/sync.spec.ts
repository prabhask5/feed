// The first sync of a large archive (spec 06, 17): 200,000 thoughts on the server, a device
// with nothing on it. Today's page is on screen within its budget while the rest streams
// in, and the main thread is never held.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import pg from "pg";
import { expect, test } from "@playwright/test";
import { JOURNAL_URL } from "../playwright.config.ts";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { fromRoot } from "../support/paths.ts";

test.use({ baseURL: JOURNAL_URL });

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  timing: { firstSyncTodayMs: number };
  frames: { longTaskMs: number };
};
const THOUGHTS = 200_000;
let db: pg.Client;

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(300_000);
  const request = await playwright.request.newContext({ baseURL: JOURNAL_URL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  // Forty years of invented thoughts, written straight into the database.
  await db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade");
  await db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz)
     select gen_random_uuid(), (select id from auth.users where email = 'owner@feed.local'),
            'Thought ' || g || ', one of a great many. #seed', now() - (g * 105 || ' minutes')::interval, 'Asia/Tokyo'
     from generate_series(0, $1 - 1) g`,
    [THOUGHTS],
  );
});
test.afterAll(async () => {
  await db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade");
  await db.end();
});

test("a first sync of 200,000 thoughts: today is on the page within its budget, and the rest streams in behind it", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await signIn(page);
  await page.addInitScript(() => {
    const seen = { first: 0, longest: 0 };
    (window as unknown as { seen: typeof seen }).seen = seen;
    new MutationObserver((_, observer) => {
      if (document.querySelector(".latest .thought")) {
        seen.first = performance.now();
        observer.disconnect();
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries())
            seen.longest = Math.max(seen.longest, entry.duration);
        }).observe({ type: "longtask" });
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/");
  const newest = page.locator(".latest .thought").first();
  await expect(newest).toContainText("Thought 0, one of a great many.");
  const first = await page.evaluate(
    () => (window as unknown as { seen: { first: number } }).seen.first,
  );
  expect(first).toBeLessThanOrEqual(budgets.timing.firstSyncTodayMs);
  await expect(page.locator(".sync-note")).toHaveText("still unpacking older pages");

  // The rest arrives without the page being asked to wait, and with the cursor in the composer.
  const started = Date.now();
  const count = () =>
    page.evaluate(async () => {
      const source = `const open = indexedDB.open("feed"); open.onsuccess = () => { const count = open.result.transaction("thoughts").objectStore("thoughts").count(); count.onsuccess = () => { postMessage(count.result); open.result.close(); }; };`;
      const worker = new Worker(
        URL.createObjectURL(new Blob([source], { type: "text/javascript" })),
      );
      const n = await new Promise<number>((resolve) =>
        worker.addEventListener("message", (event) => resolve(event.data as number)),
      );
      worker.terminate();
      return n;
    });
  await expect.poll(count, { timeout: 500_000, intervals: [2000] }).toBe(THOUGHTS);
  const all = Math.round((Date.now() - started) / 1000);
  await expect(page.locator(".sync-note")).toHaveText("");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready");
  await expect(newest).toContainText("Thought 0, one of a great many.");
  await expect(page.getByLabel("what’s on your mind")).toBeFocused();
  const longest = await page.evaluate(
    () => (window as unknown as { seen: { longest: number } }).seen.longest,
  );
  expect(longest).toBeLessThanOrEqual(budgets.frames.longTaskMs);

  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(
    file,
    `${JSON.stringify({ ...before, firstSyncTodayMs: Math.round(first), firstSyncAllSeconds: all, firstSyncLongestTaskMs: Math.round(longest) }, null, 2)}\n`,
  );
});
