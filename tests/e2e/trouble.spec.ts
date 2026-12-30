// Where there is no page (spec 23): an address of nothing, and a page that broke.
import type pg from "pg";
import type { Page } from "@playwright/test";
import {
  back,
  empty,
  emptyJournal,
  field,
  inStep,
  insert,
  isWide,
  open,
  paper,
  print,
  sheet,
  spoil,
  still,
  toPaper,
} from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

const item = (page: Page, words: string) =>
  paper(page).locator("[data-story]").filter({ hasText: words });
let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.beforeEach(() => empty(db));
test.afterAll(() => db.end());

test("an address of nothing says so, and leads to the front page", async ({ page }) => {
  await open(page);
  for (const wrong of [
    "/nowhere",
    "/paper/yesterday",
    "/paper/2026-13-45",
    "/paper/2026-02-31",
    "/settings/colours",
    "/a/b/c",
  ]) {
    await page.goto(wrong);
    const lost = sheet(page, "lost");
    await expect(lost.getByRole("heading"), wrong).toHaveText("That page was never printed.");
    await expect(lost).toContainText("The address may be an old one.");
    await expect(lost.getByRole("img")).toBeVisible();
    // On a computer the blank page is beside it.
    if (isWide(page)) await expect(field(page)).toBeVisible();
  }
  await still(page);
  await sheet(page, "lost").getByRole("button", { name: "To the front page" }).click();
  await expect(sheet(page, "lost")).toBeHidden();
  await expect(field(page)).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");
  await page.goto("/demo/nowhere");
  await expect(sheet(page, "lost").getByRole("heading")).toHaveText("That page was never printed.");
});

test("an address of the API that is none is answered in its own words", async ({ request }) => {
  for (const path of ["/api/nothing", "/api/v1/nothing", "/api/v1/thoughts/a/b/c"]) {
    const answer = await request.get(path);
    expect(answer.status(), path).toBe(404);
    expect(await answer.json(), path).toMatchObject({ error: { code: "not_found" } });
  }
  expect((await request.post("/api/v1/nothing", { data: {} })).status()).toBe(404);
});

test.describe("a page that breaks", () => {
  // It is written to the console, for whoever looks into it: the rest is asked at the end.
  test.use({ checkInvariants: false });
  // What cannot be shown, and what cannot even be read.
  for (const bad of ["words", "clock"] as const) {
    test(`at its ${bad} takes only itself with it, and can be tried again`, async ({
      page,
      invariants,
    }) => {
      await insert(db, "This one is not well.", "2024-05-06T10:00:00Z");
      await insert(db, "This one is.", "2024-05-07T10:00:00Z");
      await open(page);
      await spoil(page, "2024-05-06", bad);
      await page.goto("/paper/2024-05-06");
      await expect(paper(page).getByRole("heading")).toHaveText("Somebody spilled the ink.");
      await expect(paper(page)).toContainText("This page broke. What you wrote is kept.");
      await expect(paper(page).getByRole("button", { name: "Reload" })).toBeVisible();

      // The rest of Feed goes on: another paper, and writing.
      await page.goto("/paper/2024-05-07");
      await expect(item(page, "This one is.")).toBeVisible();
      await page.goto("/");
      await print(page, "The ink is still wet.");
      await toPaper(page);
      await expect(item(page, "The ink is still wet.")).toBeVisible();
      await inStep(page);

      await page.goto("/paper/2024-05-06");
      await expect(paper(page).getByRole("heading")).toHaveText("Somebody spilled the ink.");
      await inStep(page);
      await spoil(page, "2024-05-06", false, "Try again");
      await expect(item(page, "This one is not well.")).toBeVisible();
      await expect(back(page)).toBeHidden();
      const problems = await invariants.problems();
      expect(problems.filter((each) => !each.startsWith("console"))).toEqual([]);
    });
  }
});
