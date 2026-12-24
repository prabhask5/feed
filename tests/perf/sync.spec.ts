// The first sync of a large archive (spec 06, 17): 200,000 thoughts on the server, a device
// with nothing on it. Today's page is on screen within its budget while the rest streams
// in, and the main thread is never held.
import type pg from "pg";
import { expect, test } from "@playwright/test";
import { JOURNAL_URL } from "../playwright.config.ts";
import { emptyJournal, papers, stage } from "../support/app.ts";
import { signIn } from "../support/journal.ts";
import { budgets, measured } from "./support/budgets.ts";
import { measureFling } from "./support/fling.ts";

// The newest of the thoughts is of today wherever this runs, and at whatever hour.
test.use({ baseURL: JOURNAL_URL, timezoneId: "UTC" });

// 200,000, as the budget is written. A smaller number may be asked for on a machine short of disk.
const THOUGHTS = Number(process.env.FEED_SEED_THOUGHTS ?? 200_000);
let db: pg.Client;

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(300_000);
  db = await emptyJournal(playwright, JOURNAL_URL);
  // Forty years of invented thoughts, written straight into the database.
  await db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz)
     select gen_random_uuid(), (select id from auth.users where email = 'owner@feed.local'),
            'Thought ' || g || ', one of a great many. #seed', now() - (g * 105 || ' minutes')::interval, 'UTC'
     from generate_series(0, $1 - 1) g`,
    [THOUGHTS],
  );
});
test.afterAll(async () => {
  await db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade");
  await db.end();
});

test("a first sync of 200,000 thoughts: today’s paper is there within its budget, the rest streams in behind it, and the papers of them all are smooth", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await signIn(page);
  await page.addInitScript(() => {
    localStorage.setItem("fd-install-hint", "1");
    const seen = { first: 0, longest: 0, slow: [] as string[] };
    (window as unknown as { seen: typeof seen }).seen = seen;
    new MutationObserver((_, observer) => {
      if (document.querySelector(".paper-sheet .lead")?.textContent?.includes("Thought 0,")) {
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
  await page.goto("/paper");
  // The sheet's own: when all of them are in, it unfolds out of the press, and its copies are in the air.
  const lead = page.locator(".stage > .paper-sheet .lead");
  await expect(lead).toContainText("Thought 0, one of a great many.");
  const first = await page.evaluate(
    () => (window as unknown as { seen: { first: number } }).seen.first,
  );
  measured({ firstSyncTodayMs: Math.round(first) });
  expect(first).toBeLessThanOrEqual(budgets.timing.firstSyncTodayMs);

  // The rest arrives without the page being asked to wait.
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
  await expect(stage(page)).toHaveAttribute("data-sync", "done", { timeout: 60_000 });
  await expect(lead).toContainText("Thought 0, one of a great many.");
  const { longest, slow } = await page.evaluate(
    () => (window as unknown as { seen: { longest: number; slow: string[] } }).seen,
  );
  expect(longest, `long frames: ${slow.join(" | ")}`).toBeLessThanOrEqual(
    budgets.frames.longTaskMs,
  );

  // And the papers of those 200,000 thoughts: a fling through them is held to the same budgets as
  // the demo's.
  await page.goto("/papers");
  await expect(papers(page).locator(".tile").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const fling = await measureFling(page);
  expect(fling.travelled).toBeGreaterThan(30_000);
  expect(fling.blank).toBeLessThanOrEqual(budgets.frames.blankFrames);
  expect(fling.longestTaskMs).toBeLessThanOrEqual(budgets.frames.longTaskMs);
  expect(fling.shift, `moved: ${fling.moved.join(", ")}`).toBeLessThanOrEqual(budgets.layout.cls);
  expect(fling.p95Ms).toBeLessThanOrEqual(budgets.frames.scrollP95Ms);
  expect(fling.maxMs).toBeLessThanOrEqual(budgets.frames.scrollMaxMs);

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

  measured({
    exportMs: Math.round(exported.ms),
    exportLongestTaskMs: Math.round(exported.longest),
    exportMegabytes: Math.round(exported.bytes / 1e5) / 10,
    firstSyncAllSeconds: all,
    firstSyncLongestTaskMs: Math.round(longest),
    journalScrollP95Ms: fling.p95Ms,
    journalScrollMaxMs: fling.maxMs,
    journalBlankFrames: fling.blank,
    journalScrollLongestTaskMs: fling.longestTaskMs,
    journalScrollLayoutShift: fling.shift,
  });
});
