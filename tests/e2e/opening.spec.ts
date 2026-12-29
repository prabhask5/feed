// What is seen before the app is (spec 23): how it opens, and what there is to look at when the whole
// of it takes long to come.
import type pg from "pg";
import type { Page } from "@playwright/test";
import { emptyJournal, field, inStep, paper } from "../support/app.ts";
import { PASSCODE, signIn } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.afterAll(() => db.end());

const opening = (page: Page) => page.locator(".opening");
/** Whether anything of the page is seen through it, in the middle. */
const isOver = (page: Page) =>
  page.evaluate(() => document.elementFromPoint(innerWidth / 2, 40)?.className === "opening");

test.describe("the opening", () => {
  test.use({ opens: true });

  test("the F is struck over a page that has the cursor already; a key ends it, and is written", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/");
    await expect(opening(page)).toBeVisible();
    await expect(field(page)).toBeFocused();
    await page.keyboard.type("It");
    await expect(opening(page)).toHaveCount(0);
    await page.keyboard.type(" snowed.");
    await expect(field(page)).toHaveValue("It snowed.");
  });

  test("a touch ends it, and puts the cursor on the page; by itself it ends in time", async ({
    page,
    context,
  }) => {
    await signIn(page);
    await page.goto("/");
    await expect(opening(page)).toBeVisible();
    await opening(page).click();
    await expect(opening(page)).toHaveCount(0);
    await expect(field(page)).toBeFocused();

    const second = await context.newPage();
    await second.goto("/");
    const began = Date.now();
    await expect(opening(second)).toBeVisible();
    expect(await isOver(second)).toBe(true);
    await expect(opening(second)).toHaveCount(0, { timeout: 6000 });
    expect(Date.now() - began).toBeLessThan(5000);
    await inStep(second);
  });

  test("only what is started opens: not what is loaded again, led to, or come back to", async ({
    page,
    browser,
  }) => {
    await signIn(page);
    await page.goto("/paper");
    await expect(paper(page)).toBeVisible();
    await expect(opening(page)).toHaveCount(0);
    await page.goto("/");
    await expect(opening(page)).toHaveCount(0);
    await page.reload();
    await expect(opening(page)).toHaveCount(0);

    // Signing in leads to a page that opens out of the squares, and not a second time.
    const fresh = await browser.newContext();
    const other = await fresh.newPage();
    await other.goto("/signin");
    await expect(other.locator(".keys")).not.toHaveAttribute("data-resting");
    await other.keyboard.type(PASSCODE);
    await expect(field(other)).toBeVisible({ timeout: 20_000 });
    await expect(opening(other)).toHaveCount(0);
    await fresh.close();

    // Nor for whoever asked for less movement.
    const calm = await browser.newContext({ reducedMotion: "reduce" });
    const still = await calm.newPage();
    await signIn(still);
    await still.goto("/");
    await expect(field(still)).toBeVisible();
    await expect(opening(still)).toHaveCount(0);
    await calm.close();
  });
});

test("while the whole app is on its way to a page there is a cat to look at, and no longer", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/paper");
  await inStep(page);
  // Nothing is seen of it when the app is quick.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector(".on-the-way")) Object.assign(window, { waited: true });
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/papers");
  await inStep(page);
  expect(await page.evaluate(() => "waited" in window)).toBe(false);

  // Now its code takes a while.
  await page.evaluate(async () => {
    for (const each of await navigator.serviceWorker.getRegistrations()) await each.unregister();
    for (const name of await caches.keys()) await caches.delete(name);
  });
  let isHeld = true;
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    while (isHeld) await new Promise((done) => setTimeout(done, 100));
    await route.continue();
  });
  await page.goto("/papers", { waitUntil: "commit" });
  await expect(
    page
      .locator(".on-the-way")
      .getByRole("img", { name: "A cat watching newspapers go by on a line" }),
  ).toBeVisible();
  // The papers go by, and the cat looks after them.
  for (const part of [".line", ".sheet", ".paw", ".head", ".follows", ".tail"])
    expect(
      await page
        .locator(`.on-the-way ${part}`)
        .first()
        .evaluate((each) => each.getAnimations().map(({ playState }) => playState)),
      part,
    ).toEqual(["running"]);
  isHeld = false;
  await expect(page.getByRole("searchbox", { name: "Find a story" })).toBeVisible();
  await expect(page.locator(".on-the-way")).toHaveCount(0);
});
