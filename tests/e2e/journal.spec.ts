// The feed on the journal's own thoughts (spec 07): what was only the demo's, on thoughts
// that are on a server and were brought to the device by sync.
import pg from "pg";
import type { Page } from "@playwright/test";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

/** An invented archive: a few thoughts in two years, written in three time zones. */
const ARCHIVE: [at: string, tz: string, body: string, pinned?: boolean][] = [
  ["2026-03-10T09:00:00Z", "UTC", "The newest of all. #walk"],
  ["2026-03-10T08:00:00Z", "UTC", "The same day, an hour before."],
  // Half past eight in the morning in Tokyo, on the tenth: the earliest thought of that page.
  ["2026-03-09T23:30:00Z", "Asia/Tokyo", "Morning in Tokyo, already the tenth."],
  // Ten minutes later, and in New York still the evening of the ninth.
  ["2026-03-09T23:40:00Z", "America/New_York", "Evening in New York, still the ninth."],
  ["2026-02-20T12:00:00Z", "UTC", "A day in February, before a long quiet."],
  ["2025-12-31T22:00:00Z", "UTC", "The last thought of 2025."],
  ["2025-06-01T12:00:00Z", "UTC", "Kept where it can be found again.", true],
];

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  // This spec knows every thought in the journal: it starts from an empty one.
  await db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade");
  for (const [at, tz, body, pinned] of ARCHIVE) {
    await db.query(
      `insert into fd_thoughts (id, user_id, body, written_at, tz, pinned)
       values (gen_random_uuid(), (select id from auth.users where email = 'owner@feed.local'), $1, $2, $3, $4)`,
      [body, at, tz, pinned ?? false],
    );
  }
});
test.afterAll(async () => {
  await db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade");
  await db.end();
});

const days = (page: Page) => page.locator(".days");
async function open(page: Page): Promise<void> {
  await signIn(page);
  await page.goto("/");
  await expect(page.getByLabel("what’s on your mind")).toBeFocused();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await expect(days(page).locator(".thought").first()).toBeVisible();
}
/** The thoughts under each day's heading, as the page shows them, top to bottom. */
const pages = (page: Page) =>
  days(page)
    .locator(".days-window > *")
    .evaluateAll((rows) => {
      const found: [string, string[]][] = [];
      for (const row of rows) {
        if (row.classList.contains("day"))
          found.push([row.querySelector("h2")?.textContent ?? "", []]);
        else if (row.classList.contains("thought"))
          found.at(-1)?.[1].push(row.querySelector(".body")?.textContent ?? "");
      }
      return found;
    });

test("thoughts are on the page of the day they were written, where they were written, newest first", async ({
  page,
}) => {
  await open(page);
  // The pages near the window (only those are drawn). Asked until it is so: a day's thoughts
  // are read from the device a moment after its heading is there.
  // (On a phone the third of these days begins below what is drawn at first, now that the
  // links above the feed take two lines there: it is scrolled to, as a thumb would, and back.)
  await expect
    .poll(async () => {
      const seen = (await pages(page)).slice(0, 3);
      if (seen.length < 3 || seen.some(([, thoughts]) => thoughts.length === 0))
        await page.evaluate(() => scrollBy(0, 120));
      return seen;
    })
    .toEqual([
      [
        "Tuesday, the 10th of March",
        [
          "The newest of all. #walk",
          "The same day, an hour before.",
          "Morning in Tokyo, already the tenth.",
        ],
      ],
      ["Monday, the 9th of March", ["Evening in New York, still the ninth."]],
      ["Friday, the 20th of February", ["A day in February, before a long quiet."]],
    ]);
  await page.evaluate(() => scrollTo(0, 0));
  // Between the days: the rule of a month, a long quiet marked, and the title page of a year.
  await expect(days(page).getByRole("listitem", { name: "February 2026" })).toBeVisible();
  await expect(days(page).locator(".gap").first()).toHaveText(/sixteen quiet days$/);
  const title = page.getByRole("region", { name: "The year 2026" });
  // Further down than a phone draws at first: scrolled to, as a thumb would.
  await expect
    .poll(async () => {
      await page.evaluate(() => scrollBy(0, 300));
      return title.count();
    })
    .toBe(1);
  await expect(title.locator(".year-count")).toHaveText("five thoughts");
  await expect(title.locator("blockquote").first()).toContainText("A day in February");
  // And further back, past the year's title page, the year before.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect
    .poll(async () => (await pages(page)).slice(-2))
    .toEqual([
      ["Wednesday, the 31st of December", ["The last thought of 2025."]],
      ["Sunday, the 1st of June", ["Kept where it can be found again."]],
    ]);
  await page.evaluate(() => scrollTo(0, 0));
  // A stamp says the time on the clock where the thought was written.
  await expect(
    days(page).locator(".thought", { hasText: "Morning in Tokyo" }).locator(".stamp"),
  ).toContainText("08:30");
  await expect(
    days(page).locator(".thought", { hasText: "Evening in New York" }).locator(".stamp"),
  ).toContainText("19:40");
});

test("the pinned strip, the calendar and the ruler lead through the journal's own days", async ({
  page,
}) => {
  await open(page);
  const pinned = page.getByRole("region", { name: "Pinned" }).getByRole("button");
  await expect(pinned).toHaveText(["Kept where it can be found again."]);

  await page.getByRole("button", { name: "Jump to a date" }).click();
  const calendar = page.getByRole("dialog", { name: "Jump to a date" });
  await expect(calendar.getByRole("heading")).toHaveText("March 2026");
  // Days with thoughts say how many, where the thought was written: three on the tenth.
  await expect(
    calendar.getByRole("button", { name: "Tuesday, the 10th of March, 3 thoughts" }),
  ).toBeVisible();
  await expect(
    calendar.getByRole("button", { name: "Monday, the 9th of March, 1 thoughts" }),
  ).toBeVisible();
  await calendar.getByRole("button", { name: "A month earlier" }).click();
  await calendar.getByRole("button", { name: /the 20th of February/ }).click();
  await expect(calendar).toBeHidden();
  await expect(
    days(page).locator(".thought", { hasText: "A day in February, before a long quiet." }),
  ).toBeInViewport();

  const ruler = page.getByRole("slider", { name: "Move through time" });
  await ruler.focus();
  await page.keyboard.press("End");
  // The end of a short feed: its last page is on screen, under whichever is at the top (on
  // a tall window, all of it is).
  await expect(ruler).toHaveAttribute("aria-valuetext", /^[A-Z][a-z]+ 202[56]$/);
  await expect(
    days(page).locator(".thought", { hasText: "Kept where it can be found again." }),
  ).toBeInViewport();
  await page.getByRole("button", { name: "Back to today" }).click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test("a thought stamped today opens today's page above the rest, and is there when the app is opened again", async ({
  page,
}) => {
  await open(page);
  const field = page.getByLabel("what’s on your mind");
  await field.fill("Written just now.\nOn two lines. #now");
  await field.press("ControlOrMeta+Enter");
  const first = days(page).locator(".thought").first();
  await expect(first).toContainText("Written just now.");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  const today = await page.evaluate(() =>
    new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(new Date()),
  );
  const shown = await pages(page);
  expect(shown[0]![0]).toMatch(new RegExp(`^${today}, the \\d+(st|nd|rd|th) of `));
  expect(shown[0]![1]).toEqual(["Written just now.\nOn two lines. #now"]);
  expect(shown[1]![0]).toBe("Tuesday, the 10th of March");
  // A second one goes above the first, on the same page.
  await field.fill("And another.");
  await field.press("ControlOrMeta+Enter");
  await expect(first).toContainText("And another.");
  await expect(page.locator(".sync-note")).toHaveText("");

  await page.reload();
  await expect(days(page).locator(".thought").first()).toContainText("And another.");
  expect((await pages(page))[0]![1]).toEqual([
    "And another.",
    "Written just now.\nOn two lines. #now",
  ]);
  await db.query(
    "delete from fd_thoughts where body in ('And another.', E'Written just now.\\nOn two lines. #now')",
  );
});

test("an empty journal is the composer and a blank page, and the first thought makes its first day", async ({
  browser,
}) => {
  // Another journal's worth of nothing: the thoughts are put aside while this test looks.
  await db.query("create temp table aside as select * from fd_thoughts");
  await db.query("truncate fd_thoughts, fd_tombstones cascade");
  const context = await browser.newContext();
  const empty = await context.newPage();
  try {
    await signIn(empty);
    await empty.goto("/");
    await expect(empty.getByLabel("what’s on your mind")).toBeFocused();
    await expect(empty.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
      timeout: 30_000,
    });
    await expect(days(empty).locator(".thought")).toHaveCount(0);
    await expect(empty.getByRole("button", { name: "Jump to a date" })).toHaveCount(0);
    await empty.getByLabel("what’s on your mind").fill("The first thought of all.");
    await empty.getByLabel("what’s on your mind").press("ControlOrMeta+Enter");
    await expect(days(empty).locator(".thought")).toHaveText([/The first thought of all\./]);
    await expect(days(empty).getByRole("heading", { level: 2 })).toHaveCount(1);
    await expect(empty.getByRole("button", { name: "Jump to a date" })).toBeVisible();
  } finally {
    await context.close();
    await db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade");
    await db.query("alter table fd_thoughts disable trigger user");
    await db.query(
      "insert into fd_thoughts (id, user_id, body, written_at, tz, pinned, seq) select id, user_id, body, written_at, tz, pinned, seq from aside",
    );
    await db.query("alter table fd_thoughts enable trigger user");
    await db.query("drop table aside");
  }
});
