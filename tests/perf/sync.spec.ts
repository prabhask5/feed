// The first sync of a large archive (spec 06, 17): 200,000 thoughts on the server, a device
// with nothing on it. Today's page is on screen within its budget while the rest streams
// in, and the main thread is never held.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import pg from "pg";
import { expect, test } from "@playwright/test";
import { JOURNAL_URL } from "../playwright.config.ts";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { fromRoot } from "../support/paths.ts";
import { measureFling } from "./support/fling.ts";

test.use({ baseURL: JOURNAL_URL });

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  timing: { firstSyncTodayMs: number; exportMs: number };
  frames: { longTaskMs: number };
};
// 200,000, as the budget is written. A smaller number may be asked for on a machine short of disk.
const THOUGHTS = Number(process.env.FEED_SEED_THOUGHTS ?? 200_000);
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

test("a first sync of 200,000 thoughts: today is on the page within its budget, the rest streams in behind it, and the feed on them all is smooth", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await signIn(page);
  await page.addInitScript(() => {
    const seen = { first: 0, longest: 0, slow: [] as string[] };
    (window as unknown as { seen: typeof seen }).seen = seen;
    new MutationObserver((_, observer) => {
      if (document.querySelector(".days .thought")) {
        seen.first = performance.now();
        observer.disconnect();
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries())
            seen.longest = Math.max(seen.longest, entry.duration);
        }).observe({ type: "longtask" });
        // What a long frame was made of, for whoever has to find out why: the scripts that
        // ran in it, how long each took, and how much of the frame was style and layout.
        if (PerformanceObserver.supportedEntryTypes.includes("long-animation-frame")) {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as unknown as {
              startTime: number;
              duration: number;
              styleAndLayoutStart: number;
              scripts: {
                invoker: string;
                sourceURL: string;
                sourceFunctionName: string;
                duration: number;
                forcedStyleAndLayoutDuration: number;
              }[];
            }[]) {
              if (entry.duration < 50 || seen.slow.length >= 6) continue;
              const scripts = entry.scripts
                .map(
                  (script) =>
                    `${script.invoker}>${script.sourceURL.split("/").pop()}:${script.sourceFunctionName} ${Math.round(script.duration)}ms (layout ${Math.round(script.forcedStyleAndLayoutDuration)})`,
                )
                .join("; ");
              seen.slow.push(
                `${Math.round(entry.duration)}ms at ${Math.round(entry.startTime)}: ${scripts || "no script"}; style+layout ${Math.round(entry.startTime + entry.duration - entry.styleAndLayoutStart)}ms`,
              );
            }
          }).observe({ type: "long-animation-frame" });
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/");
  const newest = page.locator(".days .thought").first();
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
  const { longest, slow } = await page.evaluate(
    () => (window as unknown as { seen: { longest: number; slow: string[] } }).seen,
  );
  expect(longest, `long frames: ${slow.join(" | ")}`).toBeLessThanOrEqual(
    budgets.frames.longTaskMs,
  );

  // And the feed on those 200,000, read from the device a few rows at a time: a fling
  // through it is held to the same budgets as the demo's.
  const budgetsOfFeed = budgets as unknown as {
    frames: { scrollP95Ms: number; scrollMaxMs: number; blankFrames: number; longTaskMs: number };
    layout: { cls: number };
  };
  await page.waitForTimeout(1500);
  const fling = await measureFling(page);
  expect(fling.travelled).toBeGreaterThan(30_000);
  expect(fling.blank).toBeLessThanOrEqual(budgetsOfFeed.frames.blankFrames);
  expect(fling.longestTaskMs).toBeLessThanOrEqual(budgetsOfFeed.frames.longTaskMs);
  expect(fling.shift, `moved: ${fling.moved.join(", ")}`).toBeLessThanOrEqual(
    budgetsOfFeed.layout.cls,
  );
  expect(fling.p95Ms).toBeLessThanOrEqual(budgetsOfFeed.frames.scrollP95Ms);
  expect(fling.maxMs).toBeLessThanOrEqual(budgetsOfFeed.frames.scrollMaxMs);

  // And all of them out again as one zip (spec 15): within its budget, in a worker, with the
  // main thread left free.
  const exported = await page.evaluate(
    () =>
      new Promise<{ thoughts: number; bytes: number; ms: number; longest: number }>(
        (resolve, reject) => {
          let longest = 0;
          const watch = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) longest = Math.max(longest, entry.duration);
          });
          watch.observe({ type: "longtask" });
          const worker = new Worker("/workers/archive.js");
          worker.addEventListener(
            "message",
            (
              event: MessageEvent<{
                type: string;
                file?: Blob;
                thoughts?: number;
                ms?: number;
                message?: string;
              }>,
            ) => {
              if (event.data.type === "failed") reject(new Error(event.data.message));
              if (event.data.type !== "exported") return;
              const { file, thoughts, ms } = event.data;
              // A moment more, so that a task the answer itself caused is seen.
              setTimeout(() => {
                watch.disconnect();
                worker.terminate();
                resolve({ thoughts: thoughts ?? 0, bytes: file?.size ?? 0, ms: ms ?? 0, longest });
              }, 200);
            },
          );
          worker.postMessage({ type: "export" });
        },
      ),
  );
  expect(exported.thoughts).toBe(THOUGHTS);
  expect(exported.bytes).toBeGreaterThan(THOUGHTS * 300);
  expect(exported.ms).toBeLessThanOrEqual(budgets.timing.exportMs);
  expect(exported.longest).toBeLessThanOrEqual(budgets.frames.longTaskMs);

  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(
    file,
    `${JSON.stringify({ ...before, exportMs: Math.round(exported.ms), exportLongestTaskMs: Math.round(exported.longest), exportMegabytes: Math.round(exported.bytes / 1e5) / 10, firstSyncTodayMs: Math.round(first), firstSyncAllSeconds: all, firstSyncLongestTaskMs: Math.round(longest), journalScrollP95Ms: fling.p95Ms, journalScrollMaxMs: fling.maxMs, journalBlankFrames: fling.blank, journalScrollLongestTaskMs: fling.longestTaskMs, journalScrollLayoutShift: fling.shift }, null, 2)}\n`,
  );
});
