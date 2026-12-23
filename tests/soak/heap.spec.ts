// The heap after scrolling through ten years of the large archive (spec 17). Here, and not
// with the frame measures in tests/perf: those run with the frame rate uncapped, under which
// the browser now and then stops answering for a while (ARCHITECTURE.md § Outside programs), and this measure
// needs no frame times, only the weight of the heap at the end.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { fromRoot } from "../support/paths.ts";

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  memory: { heapAfterTenYearsMb: number };
};

test("memory after scrolling through ten years", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/demo?archive=large");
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
  const heapAfterTenYearsMb = Math.round(usedSize / 1024 / 1024);
  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(file, `${JSON.stringify({ ...before, heapAfterTenYearsMb }, null, 2)}\n`);
  expect(heapAfterTenYearsMb).toBeLessThanOrEqual(budgets.memory.heapAfterTenYearsMb);
});
