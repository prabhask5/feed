// The journal's own measures (spec 17): signed in, the lock in place and open, thoughts on the
// device. From the icon to a cursor, with the processor slowed four times; and from a printed
// thought to one that is kept, and to the next page.
import { expect, type Page, test } from "@playwright/test";
import { JOURNAL_URL } from "../playwright.config.ts";
import { emptyJournal, field, inStep, print, still, workerReady, write } from "../support/app.ts";
import { clearLockout, PASSCODE } from "../support/journal.ts";
import { budgets, measured } from "./support/budgets.ts";

test.use({ baseURL: JOURNAL_URL });

async function slowProcessor(page: Page, rate: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate });
}
type Seen = { cursorAt: number };
/** Notes, before any script of the page runs, the first frame in which the blank page has the cursor. */
const watchCursor = (page: Page) =>
  page.addInitScript(() => {
    const look = () => {
      if (document.activeElement?.closest(".write-sheet"))
        (window as unknown as Seen).cursorAt = performance.now();
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
const cursorAt = (page: Page) => page.evaluate(() => (window as unknown as Seen).cursorAt);

test("from the icon to a cursor, and from a thought to the next page", async ({
  page,
  context,
  playwright,
}) => {
  await (await emptyJournal(playwright, JOURNAL_URL)).end();
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  // Signed in on the pad, so that the device has its lock.
  clearLockout();
  await page.goto("/signin");
  await expect(page.locator(".keys")).not.toHaveAttribute("data-resting");
  await page.keyboard.type(PASSCODE);
  await inStep(page);
  await still(page);
  await print(page, "A thought, so that the journal is not empty.");
  await inStep(page);
  await field(page).fill("And a draft\nto put back.");
  await page.waitForTimeout(500);
  await workerReady(page);
  await page.close();

  const results: Record<string, number> = {};
  const first = await context.newPage();
  await slowProcessor(first, 4);
  await watchCursor(first);
  await first.goto("/");
  await expect(field(first)).toBeFocused();
  results.timeToCursorColdMs = Math.round(await cursorAt(first));
  await expect(field(first)).toHaveValue("And a draft\nto put back.");
  await first.close();

  // A launch from the Home Screen: nothing in memory, everything on the device, no network.
  await context.setOffline(true);
  const launched = await context.newPage();
  await slowProcessor(launched, 4);
  await watchCursor(launched);
  await launched.goto("/");
  await expect(field(launched)).toBeFocused();
  results.timeToCursorLaunchMs = Math.round(await cursorAt(launched));
  await launched.close();

  // And on a phone as fast as they are.
  const usual = await context.newPage();
  await watchCursor(usual);
  await usual.goto("/");
  await expect(field(usual)).toBeFocused();
  results.timeToCursorWarmMs = Math.round(await cursorAt(usual));

  // Printed: when the page is blank again with the cursor on it, and when the thought is kept.
  await field(usual).fill("How soon is this one kept?");
  const button = write(usual).getByRole("button", { name: "Print it" });
  const { next, kept } = await button.evaluate(
    (key) =>
      new Promise<{ next: number; kept: number }>((resolve) => {
        const area = key.closest(".write-sheet")?.querySelector("textarea") as HTMLTextAreaElement;
        let next = 0;
        const open = indexedDB.open("feed");
        open.onsuccess = () => {
          const db = open.result;
          const pressed = performance.now();
          const look = () => {
            if (!next && area.value === "" && document.activeElement === area)
              next = performance.now() - pressed;
            const all = db.transaction("thoughts").objectStore("thoughts").count();
            all.onsuccess = () => {
              if (all.result < 2) return look();
              db.close();
              resolve({ next, kept: performance.now() - pressed });
            };
          };
          (key as HTMLButtonElement).click();
          look();
        };
      }),
  );
  results.nextPageMs = Math.round(next);
  results.thoughtDurableMs = Math.round(kept);
  await context.setOffline(false);
  measured(results);
  expect(results.timeToCursorColdMs).toBeLessThanOrEqual(budgets.timing.timeToCursorColdMs);
  expect(results.timeToCursorLaunchMs).toBeLessThanOrEqual(budgets.timing.timeToCursorColdMs);
  expect(results.timeToCursorWarmMs).toBeLessThanOrEqual(budgets.timing.timeToCursorWarmMs);
  expect(results.nextPageMs).toBeLessThanOrEqual(budgets.timing.nextPageMs);
  expect(results.thoughtDurableMs).toBeLessThanOrEqual(budgets.timing.thoughtDurableMs);
});
