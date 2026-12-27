// Every paper so far, and finding a story in them (specs 11 and 23).
import type pg from "pg";
import type { Page } from "@playwright/test";
import {
  back,
  sheet,
  empty,
  emptyJournal,
  insert,
  isWide,
  laidOut,
  open,
  paper,
  papers,
  press,
  still,
  story,
} from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.beforeEach(() => empty(db));
test.afterAll(() => db.end());

const path = (page: Page) => new URL(page.url()).pathname;
const tile = (page: Page, day: string) => papers(page).locator(`[data-day="${day}"]`);
const search = (page: Page) => page.getByRole("searchbox", { name: "Find a story" });
const hits = (page: Page) => papers(page).locator(".hit");

test("a paper for each day, under its month, the newest first; one opens and goes back to its place", async ({
  page,
}) => {
  await insert(db, "The first paper of all.", "2023-02-01T10:00:00Z");
  for (const [i, words] of ["One.", "Two.", "Three.", "Four."].entries())
    await insert(db, words, `2024-05-06T${10 + i}:00:00Z`);
  await insert(db, "By itself.", "2024-05-02T10:00:00Z");
  await open(page, "/papers");
  await expect(papers(page).locator(".month")).toHaveText([
    "May 20245 thoughts",
    "February 20231 thought",
  ]);
  await expect(papers(page).locator(".tile")).toHaveText([
    /^Monday, 6 May, four thoughts6MonFour\.$/,
    /^Thursday, 2 May, one thought2ThuBy itself\.$/,
    /^Wednesday, 1 February, one thought1WedThe first paper of all\.$/,
  ]);
  // The more there is in a day, the thicker its pile.
  await expect(tile(page, "2024-05-06")).toHaveAttribute("data-pile", "3");
  await expect(tile(page, "2024-05-02")).toHaveAttribute("data-pile", "1");

  await tile(page, "2023-02-01").click();
  await expect(paper(page)).toBeVisible();
  await still(page);
  expect(path(page)).toBe("/paper/2023-02-01");
  await expect.poll(async () => (await laidOut(page)).lead).toEqual(["The first paper of all."]);
  await press(page, "paper", "Papers", "papers");
  expect(path(page)).toBe("/papers");
  await expect(tile(page, "2023-02-01")).toBeInViewport();
  await press(page, "papers", "Today", "paper");
  expect(path(page)).toBe("/paper");
});

test("with nothing written the rack is empty, and says what will be in it", async ({ page }) => {
  await open(page, "/papers");
  await expect(papers(page).getByRole("heading", { name: "No papers so far." })).toBeVisible();
});

test("ten years of papers have their room from the start, and only those near are in the page", async ({
  page,
}) => {
  await db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz)
     select gen_random_uuid(), (select id from auth.users where email = 'owner@feed.local'), 'On ' || d::date, d, 'UTC'
     from generate_series(timestamptz '2016-01-01 12:00Z', timestamptz '2025-12-31 12:00Z', '1 day') d`,
  );
  await open(page, "/papers");
  await expect(papers(page).locator(".month")).toHaveCount(120);
  const seen = await papers(page).locator(".tile").count();
  expect(seen).toBeGreaterThan(20);
  expect(seen).toBeLessThan(500);
  const scroll = papers(page).locator("[data-scroll]");
  const tall = await scroll.evaluate((at) => at.scrollHeight);
  await scroll.evaluate((at) => at.scrollTo(0, at.scrollHeight));
  await expect(tile(page, "2016-01-01")).toBeInViewport();
  await expect(tile(page, "2016-01-01")).toContainText("On 2016-01-01");
  expect(await scroll.evaluate((at) => at.scrollHeight)).toBe(tall);
  // A day far from here goes to its own place among them.
  await tile(page, "2016-01-01").click();
  await expect(paper(page)).toBeVisible();
  await still(page);
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await laidOut(page)).lead).toEqual(["On 2016-01-02"]);
});

test("a story is found as it is typed, with what was looked for marked, and leads back to the search", async ({
  page,
}) => {
  await insert(db, "The moon was out at noon.", "2024-05-06T10:00:00Z");
  const old = await insert(db, "A café on the moon, imagined.", "2022-01-02T10:00:00Z");
  await insert(db, "Nothing of the sort.", "2024-05-07T10:00:00Z");
  await open(page, "/papers");
  await search(page).fill("moo");
  await expect(hits(page)).toHaveCount(2);
  await search(page).fill("moon");
  await expect(papers(page).locator(".found")).toContainText("Two stories with “moon”");
  await expect(hits(page).locator("mark")).toHaveText(["moon", "moon"]);
  await expect(hits(page).nth(1)).toContainText("Sunday, 2 January 2022, 10:00 am");
  // Accents and capitals are not in the way.
  await search(page).fill("CAFE");
  await expect(hits(page)).toHaveCount(1);
  await expect(hits(page).locator("mark")).toHaveText("café");

  await hits(page).first().click();
  await expect(story(page)).toBeVisible();
  await still(page);
  expect(path(page)).toBe(`/t/${old}`);
  await story(page).getByRole("button", { name: "Papers" }).click();
  await expect(papers(page)).toBeVisible();
  await expect(search(page)).toHaveValue("CAFE");
  await expect(hits(page)).toHaveCount(1);
  await still(page);

  await search(page).fill("giraffe");
  await expect(
    papers(page).getByRole("heading", { name: "Nothing printed mentions “giraffe”." }),
  ).toBeVisible();
  await search(page).fill("");
  await expect(papers(page).locator(".tile")).toHaveCount(3);
});

test("a story that was found opens over the papers, which are not seen again behind it", async ({
  page,
}) => {
  await insert(db, "A heron on the wire. It never looked down.", "2024-05-06T10:00:00Z");
  await open(page, "/papers");
  await search(page).fill("heron");
  await expect(hits(page)).toHaveCount(1);
  await still(page);
  // Which sheet is on top where the story's own facts come to stand, frame after frame.
  const seen = await page.evaluate(async () => {
    const hit = document.querySelector<HTMLElement>(".hit")!;
    const box = hit.getBoundingClientRect();
    const of: string[] = [];
    hit.click();
    for (let calm = 0; calm < 30; calm++) {
      await new Promise((done) => requestAnimationFrame(done));
      const top = document
        .elementsFromPoint(box.left + box.width / 2, box.top + 20)
        .map((each) => each.closest<HTMLElement>(".stage > .view")?.dataset.view)
        .find(Boolean);
      if (top && of.at(-1) !== top) of.push(top);
      if (document.getAnimations().length > 0) calm = 0;
    }
    return of;
  });
  expect(seen.at(-1)).toBe("story");
  expect(seen.filter((name) => name === "story")).toHaveLength(1);
});

test("the year is a crossword: its squares are its days, and a white one opens its day", async ({
  page,
}) => {
  // Twelve thoughts on six days of an earlier year, all of them at eleven at night.
  for (const day of ["01-01", "01-22", "03-05", "05-06", "05-07", "12-31"])
    for (const minute of [10, 20])
      await insert(db, `Umbrella number ${minute}.`, `2024-${day}T23:${minute}:00Z`);
  await open(page, "/back/2024");
  const grid = back(page).getByRole("slider", { name: "The year in squares: 6 days written" });
  await expect(grid).toHaveAttribute("aria-valuemax", "365");
  await expect(back(page)).toContainText("2024 as a crossword. White squares are the 6 days");
  // All three clues are solved, for whoever has just come.
  const letters = back(page).locator(".clue .boxes b");
  await expect(back(page).locator(".clue")).toHaveCount(3);
  await still(page);
  for (const letter of await letters.all()) await expect(letter).toHaveCSS("opacity", "1");

  // The 22nd of January is the first square of the second row.
  const box = (await grid.boundingBox())!;
  const side = box.width / 21;
  // A square is a square, in a year of eighteen rows too.
  expect(box.height).toBeCloseTo(side * 18, 0);
  // A black one stays shut.
  await page.mouse.click(box.x + side * 1.5, box.y + side * 1.5);
  await expect(paper(page)).toBeHidden();
  await page.mouse.click(box.x + side * 0.5, box.y + side * 1.5);
  await expect(paper(page)).toBeVisible();
  await still(page);
  expect(path(page)).toBe("/paper/2024-01-22");
  await expect.poll(async () => (await laidOut(page)).lead).toEqual(["Umbrella number 20."]);

  // With the keys: from the last day of the year, which was written on too.
  await page.goBack();
  await expect(back(page)).toBeVisible();
  await still(page);
  await grid.focus();
  await page.keyboard.press("ArrowRight");
  await expect(grid).toHaveAttribute("aria-valuetext", "Tuesday, 31 December");
  await page.keyboard.press("Enter");
  await expect(paper(page)).toBeVisible();
  expect(path(page)).toBe("/paper/2024-12-31");
  // And pressed: it is the ninth of the last row.
  await page.goBack();
  await expect(back(page)).toBeVisible();
  await still(page);
  await grid.click({ position: { x: side * 8.5, y: side * 17.5 } });
  await expect(paper(page)).toBeVisible();
  expect(path(page)).toBe("/paper/2024-12-31");
});

test("the numbers on the back page are the API’s, and a count of the database’s", async ({
  page,
}) => {
  const words = ["Lamp post thinking.", "Lamp light.", "Another lamp.", "Rain.", "Soup."];
  for (let i = 0; i < 40; i++)
    await insert(
      db,
      words[i % words.length] as string,
      new Date(Date.UTC(2024, (i * 5) % 12, 1 + ((i * 3) % 28), (i * 7) % 24, i)),
    );
  await open(page, "/back/2024");
  await expect(back(page).locator(".clue")).toHaveCount(3);
  const { today, token } = await page.evaluate(async () => {
    const now = new Date();
    const two = (n: number) => String(n).padStart(2, "0");
    const session = await (await fetch("/api/v1/auth/session")).json();
    return {
      today: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`,
      token: session.access_token as string,
    };
  });
  const answer = await (
    await page.request.get(`/api/v1/back-page/2024?today=${today}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json();
  const days = (
    await db.query("select distinct local_date::text as day from fd_thoughts order by 1")
  ).rows.map((row) => row.day as string);
  expect(answer).toMatchObject({ year: 2024, thoughts: 40, written: days.length, before: null });
  expect([...(answer.squares as string)].filter((square) => square === "#")).toHaveLength(
    days.length,
  );
  await expect(back(page)).toContainText(`the ${days.length} days`);
  const shown = await back(page)
    .locator(".clue")
    .evaluateAll((clues) =>
      clues.map((clue) => ({
        clue: clue.firstChild?.parentElement?.innerText.split("\n")[0]?.replace(/^\d\. /, ""),
        answer: [...clue.querySelectorAll(".boxes i")].map((box) => box.textContent).join(""),
        note: clue.querySelector("em")?.textContent,
      })),
    );
  expect(shown).toEqual(
    answer.clues.map(({ clue, answer: letters, note }: Record<string, string>) => ({
      clue,
      answer: letters,
      note,
    })),
  );
});

test("a month is there although the browser says at once that it was out of sight and is not", async ({
  page,
}) => {
  // What a busy browser does: both reports in one call, the older one first.
  await page.addInitScript(() => {
    const Real = IntersectionObserver;
    window.IntersectionObserver = class extends Real {
      constructor(told: IntersectionObserverCallback, how?: IntersectionObserverInit) {
        const before = (entry: IntersectionObserverEntry) =>
          ({ target: entry.target, isIntersecting: !entry.isIntersecting }) as typeof entry;
        super((all, me) => told([...all.map(before), ...all], me), how);
      }
    };
  });
  for (const month of ["01", "02", "03", "04"])
    await insert(db, `Of month ${month}.`, `2024-${month}-05T10:00:00Z`);
  await open(page, "/papers");
  await expect(papers(page).locator(".tile")).toHaveCount(4);
});

test("the year is pressed to go back one, and too few thoughts have no clues", async ({ page }) => {
  await insert(db, "Long ago.", "2022-03-04T10:00:00Z");
  await insert(db, "Lately.", new Date());
  await open(page, "/back");
  const now = new Date().getFullYear();
  await expect(
    back(page).getByRole("heading", { name: "Too early for a crossword." }),
  ).toBeVisible();
  await expect(back(page)).toContainText(
    "Come back when you have written ten thoughts. One so far.",
  );
  await back(page)
    .getByRole("button", { name: `${now}. Another year` })
    .click();
  await expect(back(page).getByRole("button", { name: "2022. Another year" })).toBeVisible();
  await still(page);
  expect(path(page)).toBe("/back/2022");
  // From the first year there is, the newest again.
  await back(page).getByRole("button", { name: "2022. Another year" }).click();
  await expect(back(page).getByRole("button", { name: `${now}. Another year` })).toBeVisible();
  await still(page);
  await press(page, "back", "Front page", "paper");
  await press(page, "paper", "Back page", "back");
  if (!isWide(page)) await press(page, "back", "Write", "write");
});

test.describe("in a hurry", () => {
  // The page presses its own keys here, and what moves for that is not the owner's asking to a browser.
  test.use({ checkInvariants: false });
  test("pressed as fast as one can, Feed is where the address says, and is never left", async ({
    page,
  }) => {
    const wrong: string[] = [];
    page.on("pageerror", (error) => wrong.push(error.message));
    // Something to go back to that is Feed's too.
    await page.goto("/demo/settings");
    await still(page);
    await page.goto("/demo/paper");
    await expect(sheet(page, "paper").locator(".lead")).toBeVisible({ timeout: 30_000 });
    await still(page);
    // (Safari takes 100 changes of the address in ten seconds, which no finger comes near.)
    for (const seed of [4, 11, 23]) {
      await page.evaluate(async (from) => {
        let at = from * 7919;
        const dice = () => (at = (at * 16807) % 2147483647) / 2147483647;
        const names = ["Papers", "Back page", "Front page", "Today", "Settings", "Devices"];
        for (let i = 0; i < 9; i++) {
          const keys = [...document.querySelectorAll<HTMLElement>(".stage button")].filter(
            (each) =>
              each.checkVisibility() &&
              (names.includes(each.textContent.trim()) ||
                each.matches(".lead, .settings-sheet .row, .top button")),
          );
          const key = keys[Math.floor(dice() * keys.length)];
          key?.click();
          // As a finger that slips presses twice.
          if (dice() < 0.4) setTimeout(() => key?.click(), 10);
          await new Promise((done) => setTimeout(done, 20 + dice() * 120));
        }
      }, seed);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const [, , view = "write", under] = location.pathname.split("/");
            const at = { t: "story", settings: under ? "page" : "settings" }[view] ?? view;
            return (
              document.querySelector(`.stage > [data-view="${at}"]`)?.checkVisibility() === true
            );
          }),
        )
        .toBe(true);
      await still(page);
      expect(await page.evaluate(() => location.pathname)).toMatch(/^\/demo/);
    }
    expect(wrong).toEqual([]);
  });
});
