// Search against its budget (spec 17): 200,000 thoughts, a query at every keystroke, timed
// in the worker that answers it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { fromRoot } from "../support/paths.ts";

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  timing: { searchKeystrokeMs: number };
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

test("search at every keystroke on 200,000 thoughts", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/demo");
  await expect(page.locator(".thought").first()).toBeVisible();
  const measured = await page.evaluate(async () => {
    const worker = new Worker("/workers/search.js");
    const next = <T>(type: string) =>
      new Promise<T>((resolve) => {
        const hear = (event: MessageEvent<{ type: string }>) => {
          if (event.data.type !== type) return;
          worker.removeEventListener("message", hear);
          resolve(event.data as T);
        };
        worker.addEventListener("message", hear);
      });
    const opened = next<{ size: number; ms: number }>("ready");
    worker.postMessage({
      type: "open",
      source: { kind: "demo", archive: "large", end: "2026-06-30" },
    });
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
        const answer = next<{ ms: number; total: number }>("found");
        const began = performance.now();
        worker.postMessage({ type: "query", id: ++id, text: asked, limit: 60 });
        const { ms, total } = await answer;
        times.push(ms);
        // From the keystroke to the answer in hand, the way to the worker and back included.
        const round = performance.now() - began;
        if (round > longest.ms) longest = { text: asked, ms: round, total };
      }
    }
    times.sort((a, b) => a - b);
    return {
      size,
      made,
      keystrokes: times.length,
      median: times[Math.floor(times.length / 2)] as number,
      slowest: times.at(-1) as number,
      longest,
    };
  });
  results.searchThoughts = measured.size;
  results.searchKeystrokeMedianMs = Math.round(measured.median * 10) / 10;
  results.searchKeystrokeMs = Math.round(measured.longest.ms * 10) / 10;
  results.searchIndexMadeMs = Math.round(measured.made);
  expect(measured.size).toBeGreaterThan(200_000);
  expect(measured.keystrokes).toBeGreaterThan(60);
  // The slowest keystroke of all, there and back.
  expect(
    measured.longest.ms,
    `"${measured.longest.text}" (${measured.longest.total} answers)`,
  ).toBeLessThanOrEqual(budgets.timing.searchKeystrokeMs);
});
