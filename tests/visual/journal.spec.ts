// The visual baselines of the journal's own screens (specs 03, 11, 13): search with its
// highlights, a thread across years, every doorway of Explore, and Settings. They are drawn
// on a journal on the local stack that holds the same invented thoughts every time, with the
// page's clock frozen, by day and by night, on a phone (WebKit) and a desktop (Chromium).
import pg from "pg";
import { expect, test, type Page } from "@playwright/test";
import { encodeSketch } from "@feed/ink";
import { DESIGN_SKETCH } from "@web/lib/design/drawing.ts";
import { JOURNAL_URL } from "../playwright.config.ts";
import { ensureSetup, signIn, stack } from "../support/journal.ts";

test.use({ baseURL: JOURNAL_URL });

const NOW = new Date("2026-11-30T21:30:00Z");
const OWNER = "(select id from auth.users where email = 'owner@feed.local')";
const id = (n: number | string) => `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
/** [n, words, moment, place, the thought it answers, pinned, sketch] */
const THOUGHTS: [number, string, string, string | null, number | null, boolean, boolean][] = [
  [
    1,
    "The grey harbour again, and the café by the ferry. #harbour",
    "2026-11-30T08:10:00Z",
    "a1",
    null,
    false,
    false,
  ],
  [2, "Is the heron always there at dusk? #birds", "2026-11-29T17:40:00Z", "a1", null, true, false],
  [
    3,
    "It was, three evenings running. A naïve hope, kept.",
    "2026-11-30T17:45:00Z",
    "a1",
    2,
    false,
    false,
  ],
  [
    4,
    "A year ago today: cafe au lait and a grey harbour, the ferry late.",
    "2025-11-30T09:00:00Z",
    "a1",
    null,
    false,
    false,
  ],
  [
    5,
    "Two years ago today, in Kyoto: leaves the colour of a fox. #kyoto",
    "2024-11-30T03:00:00Z",
    "a2",
    null,
    false,
    false,
  ],
  [
    6,
    "Answering myself across a year: the harbour was never grey, it was pewter.",
    "2026-06-01T12:00:00Z",
    null,
    4,
    false,
    false,
  ],
  [
    7,
    "Awake at three, counting the ferry's horns. #night",
    "2026-03-14T03:05:00Z",
    "a1",
    null,
    false,
    false,
  ],
  [8, "", "2026-08-02T15:00:00Z", "a2", null, false, true],
  [9, "Bread, at last, that rose. #kitchen", "2026-02-10T19:30:00Z", null, null, false, false],
  [
    10,
    "The harbour by night is another harbour. #harbour #night",
    "2025-07-19T22:15:00Z",
    "a1",
    null,
    false,
    false,
  ],
  [
    11,
    "Kyoto in the rain, all umbrellas. #kyoto",
    "2024-06-21T05:30:00Z",
    "a2",
    null,
    false,
    false,
  ],
  [
    12,
    "First page of a new notebook. Nothing to say yet, and glad of it.",
    "2024-01-01T10:00:00Z",
    null,
    null,
    false,
    false,
  ],
];

let db: pg.Client;
test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: JOURNAL_URL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  await db.query(
    "truncate fd_thoughts, fd_sketches, fd_places, fd_settings, fd_tombstones, fd_applied_ops cascade",
  );
  await db.query(
    `insert into fd_places (id, user_id, name, lat, lng) values
       ($1, ${OWNER}, 'Alfama, Lisbon', 38.7118, -9.1303), ($2, ${OWNER}, 'Kyoto, Kyoto', 35.0116, 135.7681)`,
    [id("a1"), id("a2")],
  );
  await db.query(
    `insert into fd_sketches (id, user_id, data, aspect) values ($1, ${OWNER}, $2, 'landscape')`,
    [id("b1"), encodeSketch(DESIGN_SKETCH)],
  );
  // A thought before the thoughts that answer it.
  for (const [n, body, at, place, reply, pinned, sketch] of [...THOUGHTS].sort(
    (a, b) => (a[4] ?? 0) - (b[4] ?? 0),
  ))
    await db.query(
      `insert into fd_thoughts (id, user_id, body, written_at, tz, place_id, reply_to, pinned, sketch_id)
       values ($1, ${OWNER}, $2, $3, 'UTC', $4, $5, $6, $7)`,
      [id(n), body, at, place && id(place), reply && id(reply), pinned, sketch ? id("b1") : null],
    );
});
test.afterAll(async () => {
  await db.query(
    "truncate fd_thoughts, fd_sketches, fd_places, fd_settings, fd_tombstones, fd_applied_ops cascade",
  );
  await db.end();
});

const SECOND = { waitUntil: "domcontentloaded" } as const;
/** A doorway asks its worker, which may still be starting: longer than an expectation waits by itself. */
const LONG = { timeout: 20_000 };
const door =
  (name: string, shown: (page: Page) => Promise<void>, query = "") =>
  async (page: Page) => {
    await page.goto(`/explore?door=${name}${query}`, SECOND);
    await shown(page);
  };
const SCREENS: Record<string, (page: Page) => Promise<void>> = {
  // The journal itself, with a pinned thought, an answer and a sketch on its pages.
  journal: async (page) => {
    // (The feed's worker starts when the page is at rest, which can be three seconds after it
    // says it is ready: longer than an expectation waits by itself.)
    await expect(page.locator(".days .thought").first()).toBeVisible({ timeout: 20_000 });
  },
  // A phrase, and a word written without its accent: both are marked where they are.
  "search-highlights": async (page) => {
    await page.goto(`/search?q=${encodeURIComponent('"grey harbour" cafe')}`, SECOND);
    await expect(page.getByRole("status").filter({ hasText: "found" })).toHaveText(
      "2 thoughts found",
    );
    await expect(page.locator(".search mark").first()).toBeVisible();
  },
  // A thought with what it answers above and what answers it below, a year apart.
  thread: async (page) => {
    await page.goto(`/t/${id(4)}`, SECOND);
    await expect(
      page.getByRole("dialog", { name: "A thought" }).getByRole("list", { name: "Its thread" }),
    ).toBeVisible();
  },
  // The doorways themselves: a grid of cards, each with its drawing.
  explore: async (page) => {
    await page.goto("/explore", SECOND);
    await expect(page.locator(".doors li")).toHaveCount(8, LONG);
  },
  "door-today": door("today", (page) =>
    expect(page.locator(".explore .thought")).toHaveCount(2, LONG),
  ),
  "door-riffle": door(
    "riffle",
    (page) => expect(page.locator(".explore .thought")).toHaveCount(1, LONG),
    "&seed=7",
  ),
  "door-places": door("places", (page) =>
    expect(page.locator(".explore svg").first()).toBeVisible(LONG),
  ),
  "door-clock": door("clock", (page) =>
    expect(page.locator(".explore svg").first()).toBeVisible(LONG),
  ),
  "door-index": door("index", (page) =>
    expect(page.getByText("harbour").first()).toBeVisible(LONG),
  ),
  "door-word": door("word", (page) =>
    expect(page.locator(".explore input").first()).toBeVisible(LONG),
  ),
  "door-sketches": door("sketches", (page) =>
    expect(page.locator(".explore .drawn path").first()).toBeVisible(LONG),
  ),
  "door-threads": door("threads", (page) =>
    expect(page.locator(".explore .thought").first()).toBeVisible(LONG),
  ),
  settings: async (page) => {
    await page.getByRole("button", { name: "settings" }).click();
    await expect(
      page.getByRole("dialog", { name: "Settings" }).getByRole("group", { name: "Theme" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("dialog", { name: "Settings" })
        .getByRole("list", { name: "Signed-in devices" }),
    ).toBeVisible();
  },
};

for (const theme of ["day", "night"] as const) {
  test.describe(`journal, ${theme}`, () => {
    test.use({ colorScheme: theme === "night" ? "dark" : "light" });
    for (const [name, open] of Object.entries(SCREENS)) {
      test(name, async ({ page }) => {
        await page.clock.setFixedTime(NOW);
        await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
        await signIn(page, "The baseline's browser");
        await page.goto("/");
        await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
          timeout: 30_000,
        });
        // Every one of these has the journal's page under it or before it: its thoughts are
        // on it before anything else is asked.
        await expect(page.locator(".days .thought").first()).toBeVisible({ timeout: 20_000 });
        await open(page);
        await page.addStyleTag({
          content: ".scrubber:not(:focus-visible) { visibility: hidden !important; }",
        });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(800);
        // The devices' "last seen" and names are of this run: not part of the look.
        await expect(page).toHaveScreenshot(`journal-${name}-${theme}.png`, {
          maxDiffPixelRatio: 0.002,
          mask: [page.getByRole("list", { name: "Signed-in devices" })],
        });
      });
    }
  });
}
