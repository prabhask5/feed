// Search on the journal (spec 11): asked at every keystroke of an index kept on the device,
// answered with the words that matched under the marker, by year, with the network on or off.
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
const THOUGHTS: [body: string, at: string, extra?: string][] = [
  ["Rain on the long way round to the café. #walk", "2026-03-14 09:10+00"],
  ["Thinking about the train window, and rain again.", "2026-02-02 21:40+00"],
  ["A quiet morning; coffee, no rain.", "2025-11-20 07:05+00", "pinned"],
  ["Walked to the river. The naïve heron stood still. #walk", "2025-06-01 15:30+00"],
  ["Train to the coast, raincoat forgotten.", "2024-08-09 11:00+00"],
  ["Letters to write; the garden can wait.", "2024-01-03 03:20+00"],
];
test.beforeEach(async () => {
  await db.query(
    "truncate fd_thoughts, fd_places, fd_settings, fd_tombstones, fd_applied_ops cascade",
  );
  for (const [body, at, extra] of THOUGHTS) {
    await db.query(
      `insert into fd_thoughts (id, user_id, body, written_at, tz, pinned)
       select gen_random_uuid(), id, $1, $2::timestamptz, 'UTC', $3 from auth.users where email = 'owner@feed.local'`,
      [body, at, extra === "pinned"],
    );
  }
});
test.afterAll(() => db.end());

const field = (page: Page) => page.getByLabel("Search your thoughts");
const results = (page: Page) => page.locator(".search .thought");
const found = (page: Page) => page.locator(".histogram figcaption [role=status]");
const marked = (page: Page) => page.locator(".search mark.swiped").allTextContents();
/** Signs in, lets the journal arrive on the device, and opens search from the journal's page. */
async function open(page: Page): Promise<void> {
  await signIn(page);
  await page.goto("/");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await page.getByRole("link", { name: "search" }).click();
  await expect(field(page)).toBeFocused();
}

test("answers as it is typed: words by their beginning, the matches marked, by year, newest first", async ({
  page,
}) => {
  await open(page);
  await expect(results(page)).toHaveCount(0);
  await field(page).pressSequentially("rai");
  await expect(found(page)).toHaveText("4 thoughts found");
  await expect(results(page)).toHaveCount(4);
  // Newest first, under their years, each year with its count.
  await expect(page.locator(".result-year h2")).toHaveText([
    "2026 2 thoughts",
    "2025 1 thought",
    "2024 1 thought",
  ]);
  expect(await results(page).locator(".body").allTextContents()).toEqual([
    THOUGHTS[0]![0],
    THOUGHTS[1]![0],
    THOUGHTS[2]![0],
    THOUGHTS[4]![0],
  ]);
  // The words that answered, as they were written: "Rain", "rain" and the beginning of "raincoat".
  await expect.poll(() => marked(page)).toEqual(["Rain", "rain", "rain", "raincoat"]);
  // The query is in the address.
  expect(new URL(page.url()).searchParams.get("q")).toBe("rai");

  // A phrase, an accent left off, a letter wrong, a tag, an exclusion.
  const asking: [string, number, string[]][] = [
    ['"long way round"', 1, ["long way round"]],
    ["naive", 1, ["naïve"]],
    ["thinkng", 1, ["Thinking"]],
    ["#walk", 2, ["#walk", "#walk"]],
    ["rain -train", 2, ["Rain", "rain"]],
    ["is:pinned", 1, []],
    ["in:2024 train", 1, ["Train"]],
    ["hour:3", 1, []],
    ["zebra", 0, []],
  ];
  for (const [query, count, marks] of asking) {
    await field(page).fill(query);
    await expect(found(page), query).toHaveText(
      count === 1 ? "1 thought found" : `${count} thoughts found`,
    );
    await expect(results(page), query).toHaveCount(count);
    // (Two questions in a row can have as many answers: the marks say which one is answered.)
    await expect.poll(() => marked(page), query).toEqual(marks);
  }
});

test("a year's bar, the filter chips and the order each change what is asked", async ({ page }) => {
  await open(page);
  await field(page).fill("rain");
  // (The four of "rai", "raincoat" among them; and "Train" is one letter from "rain".)
  await expect(found(page)).toHaveText("4 thoughts found");
  await page.getByRole("button", { name: "2026: 2 thoughts" }).click();
  await expect(field(page)).toHaveValue("rain in:2026");
  await expect(results(page)).toHaveCount(2);
  await page.getByRole("button", { name: "2026: 2 thoughts" }).click();
  await expect(field(page)).toHaveValue("rain");
  await page.getByRole("button", { name: "oldest first" }).click();
  await expect(results(page).first().locator(".body")).toHaveText(THOUGHTS[4]![0]);
  await page.getByRole("button", { name: "pinned" }).click();
  await expect(field(page)).toHaveValue("rain is:pinned");
  await expect(found(page)).toHaveText("1 thought found");
  // A result opens as a thought does.
  await results(page).first().getByRole("link", { name: "Open this thought" }).click();
  await expect(page.getByRole("dialog", { name: "A thought" })).toContainText("A quiet morning");
});

test("the filters that take a value have controls of their own: a place, the time of day, the sky, dates", async ({
  page,
}) => {
  // Two of the thoughts were written at a place, one of them in the rain.
  await db.query(
    `insert into fd_places (id, user_id, name, lat, lng, source)
     select '0195f000-0000-7000-8000-00000000a001', id, 'The old yard', 51.5, -0.12, 'owner' from auth.users where email = 'owner@feed.local'`,
  );
  await db.query(
    `update fd_thoughts set place_id = '0195f000-0000-7000-8000-00000000a001', lat = 51.5, lng = -0.12 where body like 'Rain on%' or body like 'Letters%'`,
  );
  await db.query(
    `update fd_thoughts set weather = '{"kind":"rain","temp_c":9}'::jsonb where body like 'Rain on%'`,
  );
  await open(page);
  const more = page.getByRole("button", { name: "more", exact: true });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  // The owner's places, by name.
  const yard = page
    .getByRole("group", { name: "Place" })
    .getByRole("button", { name: "The old yard" });
  await yard.click();
  await expect(field(page)).toHaveValue('at:"The old yard"');
  await expect(yard).toHaveAttribute("aria-pressed", "true");
  await expect(found(page)).toHaveText("2 thoughts found");
  // Narrowed by the sky; one of a kind at a time.
  const weather = page.getByRole("group", { name: "Weather" });
  await weather.getByRole("button", { name: "snow" }).click();
  await expect(found(page)).toHaveText("0 thoughts found");
  await weather.getByRole("button", { name: "rain" }).click();
  await expect(field(page)).toHaveValue('at:"The old yard" weather:rain');
  await expect(weather.getByRole("button", { name: "snow" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(found(page)).toHaveText("1 thought found");
  // Pressed again, a filter is taken out.
  await weather.getByRole("button", { name: "rain" }).click();
  await yard.click();
  await expect(field(page)).toHaveValue("");
  // The time of day, round midnight; and what is typed is shown on the controls.
  await page
    .getByRole("group", { name: "Time of day" })
    .getByRole("button", { name: "night hours" })
    .click();
  await expect(field(page)).toHaveValue("hour:22-4");
  await expect(found(page)).toHaveText("1 thought found");
  await expect(results(page).locator(".body")).toHaveText([
    "Letters to write; the garden can wait.",
  ]);
  await field(page).fill("hour:5-11");
  await expect(
    page.getByRole("group", { name: "Time of day" }).getByRole("button", { name: "morning" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(found(page)).toHaveText("3 thoughts found");
  // Dates: after one day and before another.
  await field(page).fill("");
  await page.getByLabel("After this day").fill("2024-12-31");
  await expect(field(page)).toHaveValue("after:2024-12-31");
  await expect(found(page)).toHaveText("4 thoughts found");
  await page.getByLabel("Before this day").fill("2026-01-01");
  await expect(field(page)).toHaveValue("after:2024-12-31 before:2026-01-01");
  await expect(found(page)).toHaveText("2 thoughts found");
  await page.getByLabel("After this day").fill("");
  await expect(field(page)).toHaveValue("before:2026-01-01");
  await page.getByRole("button", { name: "fewer" }).click();
  await expect(page.getByRole("group", { name: "Weather" })).toHaveCount(0);
});

test("the index is made once and read back after; it learns what is written, and works with the network off", async ({
  page,
  context,
}) => {
  await open(page);
  await expect(page.locator(".search")).toHaveAttribute("data-index", "made");
  await field(page).fill("heron");
  await expect(found(page)).toHaveText("1 thought found");

  // A thought written in another tab is found without asking again.
  const other = await context.newPage();
  await other.goto("/");
  await other.getByLabel("what’s on your mind").fill("A second heron, by the weir.");
  await other.getByLabel("what’s on your mind").press("ControlOrMeta+Enter");
  await expect(other.locator(".days .thought", { hasText: "second heron" })).toBeVisible();
  await expect(found(page)).toHaveText("2 thoughts found");
  await other.close();

  // Opened again: read back, not made again. And with no network at all.
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 30_000 },
    )
    .toBe("activated");
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".search")).toHaveAttribute("data-index", "read");
  await expect(field(page)).toHaveValue("heron");
  await expect(found(page)).toHaveText("2 thoughts found");
  await expect.poll(() => marked(page)).toEqual(["heron", "heron"]);
  await context.setOffline(false);
});
