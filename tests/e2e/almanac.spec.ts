// The almanac on the journal (spec 12): the life and a year's book, counted on the device,
// every chart with a table that says the same.
import pg from "pg";
import type { Page } from "@playwright/test";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
const owner = "(select id from auth.users where email = 'owner@feed.local')";
const THOUGHTS: [body: string, at: string, place?: string][] = [
  ["The harbour at first light. #walk", "2024-03-02 05:10+00", "a1"],
  ["Harbour again, gulls and rope.", "2024-03-02 09:00+00", "a1"],
  ["A long quiet after that.", "2024-03-02 21:30+00"],
  ["Back in the garden, planting.", "2025-04-11 10:00+00", "a2"],
  ["Garden, rain, garden. #walk", "2025-04-12 03:40+00", "a2"],
  ["Garden notes: beans are up.", "2025-06-01 12:00+00", "a2"],
  ["One line for this year.", "2026-01-05 08:00+00"],
];
test.beforeEach(async () => {
  await db.query(
    "truncate fd_thoughts, fd_sketches, fd_places, fd_settings, fd_tombstones, fd_applied_ops cascade",
  );
  await db.query(
    `insert into fd_places (id, user_id, name, lat, lng) values
       ('00000000-0000-7000-8000-0000000000a1', ${owner}, 'Lisbon, Lisbon', 38.7223, -9.1393),
       ('00000000-0000-7000-8000-0000000000a2', ${owner}, 'Kyoto, Kyoto', 35.0116, 135.7681)`,
  );
  for (const [body, at, place] of THOUGHTS) {
    await db.query(
      `insert into fd_thoughts (id, user_id, body, written_at, tz, place_id, lat, lng)
       values (gen_random_uuid(), ${owner}, $1, $2::timestamptz, 'UTC', $3, $4, $5)`,
      [
        body,
        at,
        place ? `00000000-0000-7000-8000-0000000000${place}` : null,
        place === "a1" ? 38.7223 : place === "a2" ? 35.0116 : null,
        place === "a1" ? -9.1393 : place === "a2" ? 135.7681 : null,
      ],
    );
  }
});
test.afterAll(() => db.end());

const ledger = (page: Page, name: string) =>
  page
    .locator(".ledger div", { has: page.locator("dt", { hasText: new RegExp(`^${name}$`) }) })
    .locator("dd");
async function open(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await signIn(page);
  await page.goto("/");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await page.getByRole("link", { name: "almanac", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Almanac" })).toBeVisible();
}

test("the life: what the journal adds up to, each chart with its table, and a way to every year", async ({
  page,
}) => {
  await open(page);
  await expect(ledger(page, "thoughts")).toHaveText("7");
  await expect(ledger(page, "places")).toHaveText("2");
  await expect(ledger(page, "days with a thought")).toHaveText("5");
  await expect(ledger(page, "years kept")).toHaveText("3");
  await expect(ledger(page, "the busiest day")).toHaveText("2 March 2024, with 3");
  await expect(ledger(page, "the longest quiet")).toHaveText("404 days, from 3 March 2024");
  // The first and the latest, the earliest of the day and the latest at night, as thoughts.
  const firsts = page.getByRole("region", { name: "Firsts and lasts" });
  expect(await firsts.locator(".thought .body").allTextContents()).toEqual([
    "The harbour at first light. #walk",
    "One line for this year.",
    "The harbour at first light. #walk",
    "Garden, rain, garden. #walk",
  ]);
  await expect(
    firsts.getByRole("heading", { name: "The earliest you were up thinking: 05:10" }),
  ).toBeVisible();
  await expect(
    firsts.getByRole("heading", { name: "And the latest at night: 03:40" }),
  ).toBeVisible();
  // Every chart is a drawing, and beside each is a table that says the same.
  for (const drawing of [
    "Every week of 3 years, shaded by how much was written",
    "The hours of the day",
    "The days of the week",
    "The months of the year",
    "A map of every place",
  ]) {
    await expect(page.getByRole("img", { name: drawing })).toBeVisible();
  }
  const years = page.getByRole("table", { name: "Thoughts in each year" });
  expect(await years.locator("tbody tr").allTextContents()).toEqual(["20243", "20253", "20261"]);
  await expect(
    page.getByRole("table", { name: "Thoughts in each hour of the day" }).locator("tbody tr"),
  ).toHaveCount(24);
  await expect(
    page.getByRole("table", { name: "Thoughts on each day of the week" }).locator("tbody tr"),
  ).toHaveCount(7);
  await expect(
    page.getByRole("table", { name: "Thoughts in each month of the year" }).locator("tbody tr"),
  ).toHaveCount(12);
  expect(
    await page
      .getByRole("table", { name: "Thoughts at each place" })
      .locator("tbody tr")
      .allTextContents(),
  ).toEqual(["Kyoto, Kyoto3", "Lisbon, Lisbon2"]);
  await expect(page.locator(".almanac-said").first()).toContainText(
    "Most of all at Kyoto, Kyoto (3 thoughts); the farthest from there, Lisbon, Lisbon,",
  );
  await expect(
    page.getByRole("table", { name: "The most written words" }).locator("tbody tr").first(),
  ).toHaveText("garden4");

  // A year's bar opens that year's book.
  await page.getByRole("link", { name: "2025: 3 thoughts" }).click();
  await expect(page.getByRole("heading", { name: "The year 2025" })).toBeAttached();
  await expect(page.locator(".year-count")).toHaveText(
    "3 thoughts · 14 words · 0 sketches · 1 place",
  );
});

test("a year's book: how it opened and closed, its months, its own words, its busiest day, its places, and the years beside it", async ({
  page,
}) => {
  await open(page);
  await page.goto("/almanac?year=2025", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".bookends blockquote")).toHaveText([
    "the year openedBack in the garden, planting.",
    "and closedGarden notes: beans are up.",
  ]);
  await expect(page.locator(".months figure")).toHaveCount(12);
  await expect(page.getByRole("img", { name: "April: 2 thoughts" })).toBeVisible();
  expect(
    await page
      .getByRole("table", { name: "Thoughts in each month of 2025" })
      .locator("tbody tr")
      .nth(3)
      .textContent(),
  ).toBe("April2");
  // "garden" was this year's word, and no other year's.
  await expect(page.locator(".yearbook .words span").first()).toHaveText("garden");
  await expect(page.locator(".busiest")).toHaveText("11 April 2025, with 1 thought");
  await expect(page.getByRole("img", { name: "A map of the places of 2025" })).toBeVisible();
  await expect(page.locator(".almanac-said", { hasText: "New this year" })).toHaveText(
    "New this year: Kyoto, Kyoto (11 April).",
  );
  // The pages turn to the years that have thoughts.
  await expect(page.locator(".page-turns a")).toHaveText(["← 2024", "the whole life", "2026 →"]);
  await page.getByRole("link", { name: "← 2024" }).click();
  await expect(page.locator(".year-count")).toContainText("3 thoughts");
  await expect(page.locator(".busiest")).toHaveText("2 March 2024, with 3 thoughts");
  await expect(page.locator(".page-turns a")).toHaveText(["the whole life", "2025 →"]);
  // A year with nothing in it says so.
  await page.goto("/almanac?year=2019", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Nothing was written in 2019.")).toBeVisible();
});

test("counted again when the journal changes, and only then", async ({ page, context }) => {
  await open(page);
  await expect(ledger(page, "thoughts")).toHaveText("7");
  const other = await context.newPage();
  await other.goto("/");
  await other
    .getByLabel("what’s on your mind")
    .fill("An eighth, written while the almanac is open.");
  await other.getByLabel("what’s on your mind").press("ControlOrMeta+Enter");
  await expect(other.locator(".days .thought", { hasText: "An eighth" })).toBeVisible();
  await expect(ledger(page, "thoughts")).toHaveText("8");
  await other.close();
});
