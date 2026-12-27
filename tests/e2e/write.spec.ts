// The blank page (spec 23): the first thing there is, and what happens to what is written on it.
import type pg from "pg";
import type { Page } from "@playwright/test";
import {
  empty,
  emptyJournal,
  field,
  inStep,
  insert,
  isWide,
  laidOut,
  marker,
  offline,
  onServer,
  open,
  paper,
  print,
  stage,
  still,
  toPaper,
  workerReady,
  write,
} from "../support/app.ts";
import { signIn } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.beforeEach(() => empty(db));
test.afterAll(() => db.end());

const line = (page: Page) => page.locator(".quiet-line");
const count = (page: Page) => page.locator(".wheel");
const size = (page: Page) =>
  field(page).evaluate((area) => parseFloat(getComputedStyle(area).fontSize));

test("the page as sent has the blank page in it, and nothing that was written", async ({
  page,
}) => {
  const mark = marker();
  await insert(db, `Kept to itself. ${mark}`, new Date());
  await signIn(page);
  for (const path of ["/", "/paper", "/papers", "/back"]) {
    const sent = await (await page.request.get(path)).text();
    expect(sent, path).toContain("What’s the news?");
    expect(sent, path).not.toContain(mark);
  }
  await page.goto("/");
  await expect(field(page)).toBeFocused();
});

test("it says the day, the time and the moon, on the paper of the day", async ({ page }) => {
  await open(page);
  const [date, weekday] = await page.evaluate(() => {
    const now = new Date();
    return [
      `${now.toLocaleDateString("en", { weekday: "long" })}, ${now.getDate()} ${now.toLocaleDateString("en", { month: "long" })}`,
      now.getDay(),
    ] as const;
  });
  await expect(write(page).getByRole("heading", { level: 1 })).toHaveText(date);
  await expect(write(page)).toHaveClass(new RegExp(`paper-${weekday}`));
  await expect(line(page)).toHaveText(
    /^\d{1,2}:\d\d (am|pm), (new|young|half|nearly|full|waning|old)/,
  );
  await expect(count(page)).toHaveText("0");
});

test("a printed thought leaves the next page blank at once, is counted, and leads today’s paper", async ({
  page,
}) => {
  const mark = marker();
  await open(page);
  await print(page, `The kettle is louder on Sundays. ${mark}`);
  await expect(field(page)).toBeFocused();
  await expect(line(page)).toHaveText("Printed. Page one.");
  await expect(count(page)).toHaveText("1");
  await expect(line(page)).toHaveText(/^\d{1,2}:\d\d/);
  await inStep(page);
  expect(await onServer(db, mark)).toHaveLength(1);
  // With the keys of a computer too.
  await field(page).fill(`And quieter on Mondays. ${mark}`);
  await field(page).press("ControlOrMeta+Enter");
  await expect(count(page)).toHaveText("2");
  await toPaper(page);
  await expect
    .poll(() => laidOut(page))
    .toEqual({
      lead: [`And quieter on Mondays. ${mark}`],
      columns: [[`The kettle is louder on Sundays. ${mark}`]],
      brief: [],
    });
});

test("with nothing written there is nothing to print", async ({ page }) => {
  await open(page);
  await field(page).fill("   ");
  await write(page).getByRole("button", { name: "Print it" }).click();
  await still(page);
  await expect(field(page)).toBeFocused();
  await expect(count(page)).toHaveText("0");
  expect((await db.query("select count(*)::int as n from fd_thoughts")).rows[0].n).toBe(0);
});

test("the headline is smaller the longer it is", async ({ page }) => {
  await open(page);
  await expect.poll(() => size(page)).toBe(42);
  for (const [letters, px] of [
    [10, 52],
    [40, 42],
    [90, 34],
    [150, 28],
    [300, 23],
  ] as const) {
    await field(page).fill("a".repeat(letters));
    expect(await size(page), `${letters} letters`).toBe(px);
  }
});

test("a long thought is printed from where it stands", async ({ page }) => {
  await open(page);
  await field(page).fill(Array.from({ length: 60 }, (_, i) => `Line ${i}.`).join("\n"));
  const off = await field(page).evaluate(async (area) => {
    area.scrollTop = area.scrollHeight;
    const text = area.getBoundingClientRect().top - area.scrollTop;
    document.querySelector<HTMLElement>("[data-print]")!.click();
    for (let i = 0; i < 100; i++) {
      const copy = document.querySelector(".flying .written");
      if (copy) return copy.getBoundingClientRect().top - text;
      await new Promise((done) => requestAnimationFrame(done));
    }
    return undefined;
  });
  expect(Math.abs(off ?? 99)).toBeLessThan(2);
  await still(page);
});

test("what is not printed yet is still there when the app is opened again", async ({ page }) => {
  await open(page);
  await field(page).fill("Half a tho");
  // Kept a moment after the last letter.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(field(page)).toHaveValue("Half a tho");
  await inStep(page);
  await print(page, "Half a thought, finished.");
  await page.waitForTimeout(600);
  await page.reload();
  await inStep(page);
  await expect(field(page)).toHaveValue("");
});

test("on a device with no room left the words stay on the page, and it says so", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    const { prototype } = IDBObjectStore;
    const { add } = prototype;
    prototype.add = function (this: IDBObjectStore, ...what: Parameters<typeof add>) {
      if (this.name !== "thoughts") return add.apply(this, what);
      prototype.add = add;
      this.transaction.abort();
      throw new DOMException("There is no room.", "QuotaExceededError");
    };
  });
  await field(page).fill("Kept on the page.");
  await page.getByRole("button", { name: "Print it" }).click();
  await expect(line(page)).toHaveText("No room left. It is still on the page.");
  await expect(field(page)).toHaveValue("Kept on the page.");
  // All of it can be read.
  const over = await line(page).evaluate((each) => each.scrollWidth - each.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
  await still(page);
  await page.getByRole("button", { name: "Print it" }).click();
  await expect(field(page)).toHaveValue("");
});

test("words can be handed over in an address, and are not printed by it", async ({ page }) => {
  await open(page, `/new?text=${encodeURIComponent("Seen on a van: “Same day, every day.”")}`);
  await expect(field(page)).toHaveValue("Seen on a van: “Same day, every day.”");
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/");
  expect((await db.query("select count(*)::int as n from fd_thoughts")).rows[0].n).toBe(0);
});

test("with no signal the rule is dotted and a thought is kept; with signal it goes, once, and that is said", async ({
  page,
}) => {
  const mark = marker();
  await open(page);
  await workerReady(page);
  await offline(page, true);
  await expect(stage(page)).toHaveAttribute("data-away", "");
  await expect(line(page)).toHaveText("No signal. Your thoughts are kept here.");
  await print(page, `Written in a tunnel. ${mark}`);
  await expect(line(page)).toHaveText("Printed, and kept here.");
  await print(page, `And another. ${mark}`);
  await expect(stage(page)).toHaveAttribute("data-unsent", "2");
  await toPaper(page);
  await expect(paper(page).getByRole("img", { name: "Not sent yet" })).toHaveCount(2);
  if (!isWide(page)) {
    await paper(page).getByRole("button", { name: "Write" }).click();
    await still(page);
  }

  // The app is closed and opened again, still with no signal: both are there.
  await page.reload();
  await expect(count(page)).toHaveText("2");
  expect(await onServer(db, mark)).toHaveLength(0);

  await offline(page, false);
  await expect(line(page)).toHaveText("Two sent");
  await expect(stage(page)).not.toHaveAttribute("data-away");
  await inStep(page);
  expect((await onServer(db, mark)).map((row) => [row.body, row.revision])).toEqual([
    [`Written in a tunnel. ${mark}`, 1],
    [`And another. ${mark}`, 1],
  ]);
  await toPaper(page);
  await expect(paper(page).getByRole("img", { name: "Not sent yet" })).toHaveCount(0);
});
