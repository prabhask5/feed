// The almanac against its budgets (spec 17), on 200,000 thoughts over forty years: a year is
// worked out again within its budget, the life is added up from its years within its own,
// and none of it holds the main thread.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { fromRoot } from "../support/paths.ts";

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  timing: { almanacFromCacheMs: number; almanacRecomputeMs: number };
  frames: { longTaskMs: number };
};
const results: Record<string, number> = {};
test.afterEach(() => {
  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(file, `${JSON.stringify({ ...before, ...results }, null, 2)}\n`);
});

test("the almanac of 200,000 thoughts: a year worked out again, the life added up, the main thread left free", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/demo");
  await expect(page.locator(".thought").first()).toBeVisible();
  const measured = await page.evaluate(async () => {
    let longest = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) longest = Math.max(longest, entry.duration);
    }).observe({ type: "longtask" });
    const worker = new Worker("/workers/almanac.js");
    const next = <T>(type: string) =>
      new Promise<T>((resolve) => {
        const hear = (event: MessageEvent<{ type: string }>) => {
          if (event.data.type !== type) return;
          worker.removeEventListener("message", hear);
          resolve(event.data as T);
        };
        worker.addEventListener("message", hear);
      });
    const opened = next<{
      life: { thoughts: number; years: [number, number][] };
      ms: number;
      slowestYearMs: number;
      sumMs: number;
    }>("life");
    worker.postMessage({
      type: "open",
      source: { kind: "demo", archive: "large", end: "2026-06-30" },
    });
    const { life, ms, slowestYearMs, sumMs } = await opened;
    // A year's book, asked of years already in hand: the words that were its own, its new places.
    const began = performance.now();
    const book = next<{ stats: { thoughts: number } }>("year");
    worker.postMessage({ type: "year", id: 1, year: 2020 });
    const { stats } = await book;
    const bookMs = performance.now() - began;
    await new Promise((resolve) => setTimeout(resolve, 100));
    return {
      thoughts: life.thoughts,
      years: life.years.length,
      most: Math.max(...life.years.map(([, n]) => n)),
      ms,
      slowestYearMs,
      sumMs,
      bookMs,
      inBook: stats.thoughts,
      longest,
    };
  });
  results.almanacThoughts = measured.thoughts;
  results.almanacRecomputeMs = Math.round(measured.slowestYearMs);
  results.almanacFromCacheMs = Math.round(measured.sumMs + measured.bookMs);
  results.almanacEverythingMs = Math.round(measured.ms);
  expect(measured.thoughts).toBeGreaterThan(200_000);
  expect(measured.years).toBeGreaterThanOrEqual(40);
  expect(measured.most).toBeGreaterThan(4000);
  expect(measured.inBook).toBeGreaterThan(4000);
  // The slowest of the forty years, worked out from its thoughts.
  expect(measured.slowestYearMs).toBeLessThanOrEqual(budgets.timing.almanacRecomputeMs);
  // From years already worked out: the life added up, and a year's book made.
  expect(measured.sumMs + measured.bookMs).toBeLessThanOrEqual(budgets.timing.almanacFromCacheMs);
  expect(measured.longest).toBeLessThanOrEqual(budgets.frames.longTaskMs);
});
