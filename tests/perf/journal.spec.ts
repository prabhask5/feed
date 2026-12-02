// Time to cursor on the journal's own page (spec 08, 17): signed in, the lock in place and
// open, a draft to put back, thoughts on the device. With the processor slowed four times:
// a first visit, and a launch from the device with no network.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { JOURNAL_URL } from "../playwright.config.ts";
import { clearLockout, ensureSetup, PASSCODE } from "../support/journal.ts";
import { fromRoot } from "../support/paths.ts";

test.use({ baseURL: JOURNAL_URL });

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  timing: { timeToCursorColdMs: number };
};

async function slowProcessor(page: Page, rate: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate });
}
/** Notes, before any script of the page runs, the first frame in which the composer has the cursor. */
const watchCursor = (page: Page) =>
  page.addInitScript(() => {
    const look = () => {
      if (document.activeElement?.id === "thought")
        (window as unknown as { cursorAt: number }).cursorAt = performance.now();
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
const cursorAt = (page: Page) =>
  page.evaluate(() => (window as unknown as { cursorAt: number }).cursorAt);

test("time to cursor on the journal: a first visit, and a launch from the device", async ({
  page,
  context,
  playwright,
}) => {
  const request = await playwright.request.newContext({ baseURL: JOURNAL_URL });
  await ensureSetup(request);
  await request.dispose();
  // Signed in on the pad, so that the device has its lock; then a thought and a draft.
  clearLockout();
  await page.goto("/signin");
  await expect(page.getByRole("button", { name: "1", exact: true })).toBeEnabled();
  await page.keyboard.type(PASSCODE);
  const field = page.getByLabel("what’s on your mind");
  await expect(field).toBeFocused();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await field.fill("A thought, so that the journal is not empty.");
  await field.press("ControlOrMeta+Enter");
  await expect(page.locator(".days .thought").first()).toBeVisible();
  await field.fill("And a draft\nto put back.");
  await page.waitForTimeout(500);
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 30_000 },
    )
    .toBe("activated");
  await page.close();

  const results: Record<string, number> = {};
  const first = await context.newPage();
  await slowProcessor(first, 4);
  await watchCursor(first);
  await first.goto("/");
  await expect(first.locator("#thought")).toBeFocused();
  results.journalTimeToCursorMs = Math.round(await cursorAt(first));
  await expect(first.locator("#thought")).toHaveValue("And a draft\nto put back.");
  await first.close();

  // A launch from the Home Screen: nothing in memory, everything on the device, no network.
  await context.setOffline(true);
  const launched = await context.newPage();
  await slowProcessor(launched, 4);
  await watchCursor(launched);
  await launched.goto("/");
  await expect(launched.locator("#thought")).toBeFocused();
  results.journalTimeToCursorLaunchMs = Math.round(await cursorAt(launched));
  await expect(launched.locator(".days .thought").first()).toBeVisible();
  await context.setOffline(false);

  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(file, `${JSON.stringify({ ...before, ...results }, null, 2)}\n`);
  expect(results.journalTimeToCursorMs).toBeLessThanOrEqual(budgets.timing.timeToCursorColdMs);
  expect(results.journalTimeToCursorLaunchMs).toBeLessThanOrEqual(
    budgets.timing.timeToCursorColdMs,
  );
});
