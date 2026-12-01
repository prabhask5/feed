// The device's check of the passcode against its budget (spec 05, 17): argon2id in a worker,
// so its time is the wait before the app opens, and never a held main thread.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { fromRoot } from "../support/paths.ts";

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  timing: { unlockVerifyMs: number };
  frames: { longTaskMs: number };
};

test("checking a passcode on the device: its time, and the main thread left free", async ({
  page,
}) => {
  await page.goto("/demo");
  await expect(page.locator(".thought").first()).toBeVisible();
  const measured = await page.evaluate(async () => {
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
  expect(measured.verifier).toMatch(/^\$argon2id\$v=19\$m=32768,t=2,p=1\$/);
  expect(measured.right).toBe(true);
  expect(measured.wrong).toBe(false);
  expect(measured.slowest).toBeLessThanOrEqual(budgets.timing.unlockVerifyMs);
  expect(measured.longest).toBeLessThanOrEqual(budgets.frames.longTaskMs);

  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(
    file,
    `${JSON.stringify({ ...before, unlockVerifyMs: Math.round(measured.slowest) }, null, 2)}\n`,
  );
});
