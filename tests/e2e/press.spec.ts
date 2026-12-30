// The press (spec 23): every movement from one sheet to another plays to its end in every browser,
// leaves nothing behind, gives way to the next one, and is not there for those who ask for less motion.
import type pg from "pg";
import type { Page } from "@playwright/test";
import {
  aBreath,
  back,
  emptyJournal,
  field,
  insert,
  isWide,
  open,
  paper,
  papers,
  settings,
  settingsPage,
  slip,
  stage,
  still,
  story,
  toPaper,
} from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
const at = (daysAgo: number, hour: number) => {
  const day = new Date();
  day.setDate(day.getDate() - daysAgo);
  day.setHours(hour, 0, 0, 0);
  return day;
};
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
  for (let i = 0; i < 12; i++) await insert(db, `Thought ${i} of them.`, at(i % 4, i % 3));
});
test.afterAll(() => db.end());

const key = (sheet: ReturnType<typeof paper>, name: string) =>
  sheet.getByRole("button", { name, exact: true }).click();
/** Every way from one sheet to another, one after the other, and where each ends. */
const WAYS: [
  name: string,
  go: (page: Page) => Promise<unknown>,
  to: (page: Page) => ReturnType<typeof paper>,
][] = [
  ["the paper unfolds", toPaper, paper],
  ["it turns over", (page) => key(paper(page), "Back page"), back],
  ["and again", (page) => key(back(page), "Front page"), paper],
  ["a story opens", (page) => paper(page).locator(".lead").click(), story],
  ["it closes", (page) => story(page).locator(".top button").click(), paper],
  ["yesterday’s comes up", (page) => paper(page).locator("[data-beneath]").click(), paper],
  ["it goes on the pile", (page) => key(paper(page), "Papers"), papers],
  ["the settings cover the papers", (page) => key(papers(page), "Settings"), settings],
  [
    "a page covers them",
    (page) => settings(page).getByRole("button", { name: "Devices" }).click(),
    settingsPage,
  ],
  ["back to the settings", (page) => settingsPage(page).locator(".top button").click(), settings],
  ["back to the papers", (page) => settings(page).locator(".top button").click(), papers],
  [
    "a day opens out of the pile",
    (page) => papers(page).locator("[data-day]").nth(1).click(),
    paper,
  ],
  [
    "a page is torn",
    async (page) => {
      await paper(page).locator(".lead").click();
      await still(page);
      await key(story(page), "Throw away");
    },
    paper,
  ],
];

/** One sheet is on show (beside the blank page, which is not counted), and no copy, roller or half hidden sheet is left. */
async function isWhole(page: Page, shown = 1): Promise<void> {
  // (Between two steps of a movement nothing moves either.)
  await expect.poll(() => whatIsLeft(page)).toEqual({ copies: 0, shown, styled: [] });
}
const whatIsLeft = (page: Page) =>
  stage(page).evaluate((root) => ({
    copies: root.querySelectorAll("[data-air] > *, .roller, .blind").length,
    shown: root.querySelectorAll(":scope > .view:not([hidden], [data-always])").length,
    styled: [...root.querySelectorAll<HTMLElement>(":scope > .view:not([hidden]), .printed")]
      .filter((sheet) => sheet.style.visibility || sheet.style.clipPath || sheet.style.zIndex)
      .map((sheet) => sheet.className),
  }));

test("each movement ends where it should and leaves nothing behind", async ({ page }) => {
  test.slow();
  await open(page);
  for (const [name, go, to] of WAYS)
    await test.step(name, async () => {
      await go(page);
      await expect(to(page)).toBeVisible();
      await still(page);
      await isWhole(page);
    });
  await expect(slip(page)).toContainText("Thrown away.");
  if (isWide(page)) return;
  await key(paper(page), "Write");
  await expect(field(page)).toBeVisible();
  await still(page);
  await isWhole(page, 0);
});

test("what is pressed during a movement does not wait for it", async ({ page }) => {
  await open(page, "/paper");
  // (Pressed by the page itself, at another moment of each: nobody waits for a key to stand still.)
  const names = ["Back page", "Front page", "Papers", "Today", "Back page", "Papers", "Back page"];
  for (const [i, name] of names.entries()) {
    await page.evaluate(
      (words) =>
        [
          ...document.querySelectorAll<HTMLElement>(
            ".stage > .view:not([hidden], [data-always]) .bar button",
          ),
        ]
          .find((each) => each.textContent.trim() === words)
          ?.click(),
      name,
    );
    await page.waitForTimeout(90 + ((i * 137) % 300));
  }
  await expect(back(page)).toBeVisible();
  await still(page);
  await isWhole(page);
});

test("while a page is read its shape is there, and it says that it is busy", async ({ page }) => {
  await open(page, "/paper");
  // What counts the year takes its time.
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, ...what: Parameters<typeof post>) {
      setTimeout(() => post.apply(this, what), 1500);
    } as typeof post;
  });
  await key(paper(page), "Back page");
  const sheet = back(page);
  await expect(sheet.locator(".roller.dry")).toBeVisible();
  await expect(sheet).toHaveAttribute("aria-busy", "true");
  expect(await sheet.locator(".blind i").count()).toBeGreaterThan(5);
  await expect(sheet).not.toHaveAttribute("aria-busy", "true");
  await still(page);
  await isWhole(page);
});

test("with reduced motion the pages change at once, with no press", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.evaluate(() => {
    const seen = window as unknown as { moved: number };
    seen.moved = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      seen.moved++;
      return animate.apply(this, args);
    };
  });
  for (const [, go, to] of WAYS) {
    await go(page);
    await expect(to(page)).toBeVisible();
    await isWhole(page);
    await aBreath(page);
  }
  expect(await page.evaluate(() => (window as unknown as { moved: number }).moved)).toBe(0);
});
