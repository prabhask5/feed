// The doorways (spec 11): each one opens on the journal as it is on the device, and leads on.
import pg from "pg";
import type { Page } from "@playwright/test";
import { encodeSketch } from "@feed/ink";
import { DESIGN_SKETCH } from "@web/lib/design/drawing.ts";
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
const pad = (n: number) => String(n).padStart(2, "0");
const NOW = new Date();
const YEAR = NOW.getFullYear();
/** Today's date, a number of years ago, as the browser will have it. */
const onThisDay = (yearsAgo: number) =>
  `${YEAR - yearsAgo}-${pad(NOW.getMonth() + 1)}-${pad(NOW.getDate())}`;
const owner = "(select id from auth.users where email = 'owner@feed.local')";

test.beforeEach(async () => {
  await db.query(
    "truncate fd_thoughts, fd_sketches, fd_places, fd_settings, fd_tombstones, fd_applied_ops cascade",
  );
  await db.query(
    `insert into fd_places (id, user_id, name, lat, lng) values
       ('00000000-0000-7000-8000-0000000000a1', ${owner}, 'Bushwick, New York', 40.6782, -73.9442),
       ('00000000-0000-7000-8000-0000000000a2', ${owner}, 'Kyoto, Kyoto', 35.0116, 135.7681)`,
  );
  await db.query(
    `insert into fd_sketches (id, user_id, data, aspect) values ('00000000-0000-7000-8000-0000000000b1', ${owner}, $1, 'landscape')`,
    [encodeSketch(DESIGN_SKETCH)],
  );
  const thoughts: [
    id: string,
    body: string,
    at: string,
    place: string | null,
    reply: string | null,
    sketch: string | null,
  ][] = [
    [
      "01",
      "A heron on the canal this morning. #birds",
      `${onThisDay(1)} 08:10+00`,
      "a1",
      null,
      null,
    ],
    [
      "02",
      "Two years back: the same canal, no heron.",
      `${onThisDay(2)} 09:30+00`,
      "a1",
      null,
      null,
    ],
    [
      "03",
      "Kyoto in the rain, temple bells. #travel",
      `${YEAR - 1}-03-03 03:20+00`,
      "a2",
      null,
      null,
    ],
    [
      "04",
      "Couldn't sleep; thinking about the heron.",
      `${YEAR - 1}-06-10 03:45+00`,
      null,
      null,
      null,
    ],
    [
      "05",
      "The heron again, and I was glad of it. #birds",
      `${YEAR - 1}-06-12 17:00+00`,
      "a1",
      "04",
      null,
    ],
    ["06", "Still glad. Herons all week.", `${YEAR - 1}-06-20 12:00+00`, null, "05", null],
    ["07", "", `${YEAR - 2}-09-09 10:00+00`, null, null, "b1"],
    [
      "08",
      "Bells from the temple at dusk. #travel",
      `${YEAR - 1}-03-04 09:00+00`,
      "a2",
      null,
      null,
    ],
  ];
  for (const [id, body, at, place, reply, sketch] of thoughts) {
    await db.query(
      `insert into fd_thoughts (id, user_id, body, written_at, tz, place_id, lat, lng, reply_to, sketch_id)
       values ($1, ${owner}, $2, $3::timestamptz, 'UTC', $4, $5, $6, $7, $8)`,
      [
        `00000000-0000-7000-8000-0000000000${id}`,
        body,
        at,
        place && `00000000-0000-7000-8000-0000000000${place}`,
        place === "a1" ? 40.6782 : place === "a2" ? 35.0116 : null,
        place === "a1" ? -73.9442 : place === "a2" ? 135.7681 : null,
        reply && `00000000-0000-7000-8000-0000000000${reply}`,
        sketch && `00000000-0000-7000-8000-0000000000${sketch}`,
      ],
    );
  }
});
test.afterAll(() => db.end());

const bodies = (page: Page, within = ".explore") =>
  page.locator(`${within} .thought .body`).allTextContents();
/** Signs in, lets the journal arrive, and goes through the explore page to a door. */
async function open(page: Page, door?: string): Promise<void> {
  // The note about the Home Screen is shown once, over the foot of a phone's page; these are every time after.
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await signIn(page);
  await page.goto("/");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await page.getByRole("link", { name: "explore", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Explore" })).toBeVisible();
  await expect(page.locator(".doors li")).toHaveCount(8);
  if (door) await page.getByRole("link", { name: door, exact: true }).click();
}

test("on this day: today's date in earlier years, offered on the journal and never pressed", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/");
  // The note is beside the status, and moves nothing; the owner can say "not today".
  const note = page.getByRole("link", { name: "on this day, a year ago" });
  await expect(note).toBeVisible();
  await note.click();
  await expect(page.getByRole("heading", { name: "On this day" })).toBeVisible();
  await expect(page.locator(".result-year h2")).toHaveText([
    `${YEAR - 1} 1 thought`,
    `${YEAR - 2} 1 thought`,
  ]);
  expect(await bodies(page)).toEqual([
    "A heron on the canal this morning. #birds",
    "Two years back: the same canal, no heron.",
  ]);

  // (WebKit can leave a second navigation of a busy page short of `load`: ARCHITECTURE.md § Outside programs.)
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Not today" }).click();
  await expect(page.getByRole("link", { name: /on this day/ })).toHaveCount(0);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await page.waitForTimeout(400);
  await expect(page.getByRole("link", { name: /on this day/ })).toHaveCount(0);
});

test("riffle: lands on a thought, the same one for the same seed, and shows its day", async ({
  page,
}) => {
  await open(page, "Riffle");
  await expect(page.locator(".explore .thought")).toHaveCount(1);
  // With a seed in the address the landing is always the same.
  await page.goto("/explore?door=riffle&seed=7", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".explore .thought")).toHaveCount(1);
  const [first] = await page
    .locator(".explore .thought")
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.thought));
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".explore .thought")).toHaveCount(1);
  expect(await page.locator(".explore .thought").first().getAttribute("data-thought")).toBe(first);
  // Riffled again it is (with eight thoughts, sooner or later) another.
  const seen = new Set([first]);
  for (let i = 0; i < 12 && seen.size < 2; i++) {
    const before = await page.locator(".landing").getAttribute("data-riffle");
    await page.getByRole("button", { name: "riffle again" }).click();
    // The landing on screen is the new riffle's, not the last one's still showing.
    await expect(page.locator(".landing")).not.toHaveAttribute("data-riffle", before ?? "");
    await expect(page.locator(".explore .thought")).toHaveCount(1);
    seen.add(
      (await page.locator(".explore .thought").first().getAttribute("data-thought")) ?? undefined,
    );
  }
  expect(seen.size).toBeGreaterThan(1);
  // "Show me that day" is the journal, at that day.
  const day = await page.locator(".explore .thought").first().getAttribute("data-day");
  await page.getByRole("button", { name: "show me that day" }).click();
  await expect(page.locator(`.days .thought[data-day="${day}"]`).first()).toBeInViewport({
    timeout: 15_000,
  });
});

test("places: a map drawn from what is on the device, and a place's thoughts in the order of time", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).origin));
  await open(page, "Places");
  await expect(
    page
      .getByRole("img", { name: "A map of where your thoughts were written" })
      .locator(".map-pin"),
  ).toHaveCount(2);
  await expect(page.locator(".place-list li")).toHaveCount(2);
  await page.getByRole("button", { name: /BUSHWICK, NEW YORK\s*3 thoughts/ }).click();
  await expect(page.locator(".explore .thought")).toHaveCount(3);
  expect(await bodies(page)).toEqual([
    "Two years back: the same canal, no heron.",
    "The heron again, and I was glad of it. #birds",
    "A heron on the canal this morning. #birds",
  ]);
  // Nearer, the map is about that place; and nothing was asked of anyone but this app and its Supabase.
  await page.getByRole("button", { name: "16× nearer" }).click();
  const box = await page.locator(".map-drawing").getAttribute("viewBox");
  expect(box!.split(" ").map(Number)[2]).toBeCloseTo(1000 / 16, 3);
  // Nearer than the world, the largest towns in view are named, from the device's own list.
  const towns = page.locator(".map-town text");
  await expect(towns.filter({ hasText: /^New York City$/ })).toHaveCount(1, { timeout: 20_000 });
  expect(await towns.count()).toBeLessThanOrEqual(12);
  await page.getByRole("button", { name: "the world" }).click();
  await expect(towns).toHaveCount(0);
  await page.getByRole("button", { name: "64× nearer" }).click();
  await expect(towns.first()).toBeVisible({ timeout: 20_000 });
  const own = [new URL(page.url()).origin, new URL(stack().url).origin];
  expect([...new Set(asked)].filter((origin) => !own.includes(origin))).toEqual([]);
});

test("the clock: the hours thoughts were written in, and what was thought at three in the morning", async ({
  page,
}) => {
  await open(page, "The clock");
  await expect(
    page.getByRole("img", { name: "The hours of the day your thoughts were written in" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "3:00, 2 thoughts", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "4:00, 0 thoughts", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "3:00, 2 thoughts", exact: true }).click();
  await expect(page.locator(".result-year h2")).toHaveText("3:00 2 thoughts");
  expect(await bodies(page)).toEqual([
    "Couldn't sleep; thinking about the heron.",
    "Kyoto in the rain, temple bells. #travel",
  ]);
  await expect(
    page.getByRole("img", { name: "The days of the week your thoughts were written on" }),
  ).toBeVisible();
});

test("the index: every tag and place by the alphabet, each day a way to that day", async ({
  page,
}) => {
  await open(page, "The index");
  const tags = page.getByRole("region", { name: "Tags" });
  await expect(tags.locator("li a")).toHaveText(["#birds", "#travel"]);
  await expect(page.getByRole("region", { name: "Places" }).locator("li a")).toHaveText([
    "Bushwick, New York",
    "Kyoto, Kyoto",
  ]);
  await expect(tags.locator("li").nth(1).locator("button")).toHaveCount(2);
  // A day's reference opens the journal at that day; a tag is a search for it.
  await tags.locator("li").nth(1).locator("button").first().click();
  await expect(page.locator(`.days .thought[data-day="${YEAR - 1}-03-03"]`).first()).toBeInViewport(
    { timeout: 15_000 },
  );
  await page.goto("/explore?door=index", { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "#birds" }).click();
  await expect(page.getByLabel("Search your thoughts")).toHaveValue("#birds");
  await expect(page.locator(".histogram figcaption [role=status]")).toHaveText("2 thoughts found");
});

test("word lens: when a word first and last appeared, and when it came most", async ({ page }) => {
  await open(page, "Word lens");
  await page.getByLabel("A word").fill("heron");
  await expect(page.locator(".explore [role=status]")).toHaveText("“heron” is in 5 thoughts.");
  const ends = page.getByRole("region", { name: "The first and the last" });
  await expect(ends.locator(".thought")).toHaveCount(2);
  const peak = page.getByRole("region", { name: "Its peak" });
  await expect(peak.locator("h2")).toHaveText(`June ${YEAR - 1} 3 thoughts`);
  await expect(peak.locator(".thought")).toHaveCount(3);
  await page.getByLabel("A word").fill("zebra");
  await expect(page.locator(".explore [role=status]")).toHaveText("“zebra” is nowhere yet.");
});

test("sketchbook: only the drawings, by year, each a way to its thought", async ({ page }) => {
  await open(page, "Sketchbook");
  await expect(page.locator(".result-year h2")).toHaveText(`${YEAR - 2} 1 drawing`);
  const drawing = page.locator(".contact-sheet a");
  await expect(drawing.getByRole("img", { name: "A sketch" }).locator("path")).toHaveCount(
    DESIGN_SKETCH.strokes.length,
  );
  await drawing.click();
  await expect(page.getByRole("dialog", { name: "A thought" })).toBeVisible();
});

test("threads and echoes: thoughts that answer earlier ones, and others like a thought", async ({
  page,
}) => {
  await open(page, "Threads");
  const thread = page.getByRole("region", { name: "A thread of 3 thoughts" });
  await expect(thread.locator(".thought")).toHaveCount(3);
  expect(await bodies(page, ".thread")).toEqual([
    "Couldn't sleep; thinking about the heron.",
    "The heron again, and I was glad of it. #birds",
    "Still glad. Herons all week.",
  ]);
  // From a thought, its echoes: the same words, the same place, the same hour.
  await thread.locator(".thought").nth(1).getByRole("link", { name: "Open this thought" }).click();
  await page
    .getByRole("dialog", { name: "A thought" })
    .getByRole("link", { name: "echoes" })
    .click();
  await expect(page.getByRole("heading", { name: "Echoes" })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Others the word “heron”" }).locator(".thought").first(),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Others at Bushwick, New York" }).locator("h2"),
  ).toContainText("2 thoughts");
});
