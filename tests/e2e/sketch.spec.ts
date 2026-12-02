// Sketches on the journal's page (spec 09): a drawing that is on the server is fetched when
// it is looked at, read off the main thread, and drawn as SVG in its inks.
import { readFileSync } from "node:fs";
import pg from "pg";
import type { Page } from "@playwright/test";
import { encodeSketch } from "@feed/ink";
import { DESIGN_SKETCH } from "@web/lib/design/drawing.ts";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { fromRoot } from "../support/paths.ts";
import { expect, test } from "./support/fixtures.ts";

const tokens = JSON.parse(readFileSync(fromRoot("packages/ui-tokens/tokens.json"), "utf8")) as {
  color: Record<"sketch-0", { day: string; night: string }>;
};
/** A colour as a browser reports it. */
const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
test.beforeEach(async () => {
  await db.query("truncate fd_thoughts, fd_sketches, fd_tombstones, fd_applied_ops cascade");
  // A thought with a drawing and words, and one that is a drawing alone, made on another device.
  await db.query(
    `with owner as (select id from auth.users where email = 'owner@feed.local'),
          drawn as (insert into fd_sketches (id, user_id, data, aspect)
                    select gen_random_uuid(), owner.id, $1, 'landscape' from owner, generate_series(1, 2) returning id, user_id)
     insert into fd_thoughts (id, user_id, body, sketch_id, written_at, tz)
     select gen_random_uuid(), user_id, case when row_number() over () = 1 then 'The house, as I remember it.' else '' end, id,
            timestamptz '2026-04-02 10:00+00' - (row_number() over () || ' hours')::interval, 'UTC'
     from drawn`,
    [encodeSketch(DESIGN_SKETCH)],
  );
});
test.afterAll(() => db.end());

const days = (page: Page) => page.locator(".days");
async function open(page: Page): Promise<void> {
  await signIn(page);
  await page.goto("/");
  await expect(page.getByLabel("what’s on your mind")).toBeFocused();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
}

test("a thought's sketch is drawn from its strokes, in its inks, in the room the feed kept for it", async ({
  page,
}) => {
  await open(page);
  const withWords = days(page).locator(".thought", { hasText: "The house, as I remember it." });
  const drawing = withWords.getByRole("img", { name: "A sketch" });
  await expect(drawing).toBeVisible();
  // One path for each stroke, each filled with one of the five inks, never a canvas.
  await expect(drawing.locator("path")).toHaveCount(DESIGN_SKETCH.strokes.length);
  const inks = await drawing
    .locator("path")
    .evaluateAll((paths) => paths.map((path) => (path as SVGPathElement).style.fill));
  expect(new Set(inks)).toEqual(
    new Set(DESIGN_SKETCH.strokes.map((stroke) => `var(--sketch-${stroke.ink})`)),
  );
  await expect(days(page).locator("canvas")).toHaveCount(0);
  // The sheet is landscape, and the box is the one the feed measures for a sketch.
  const box = await withWords.locator(".sketch-art").boundingBox();
  expect(Math.round(box!.height)).toBe(176);
  const shape = await drawing.boundingBox();
  expect(shape!.width / shape!.height).toBeCloseTo(1000 / 750, 1);
  // A drawing alone is a thought too.
  await expect(days(page).getByRole("img", { name: "A sketch" })).toHaveCount(2);

  // Fetched once and kept: opened again with no network, it is still drawn.
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 30_000 },
    )
    .toBe("activated");
  await page.context().setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(
    days(page).getByRole("img", { name: "A sketch" }).first().locator("path"),
  ).toHaveCount(DESIGN_SKETCH.strokes.length);
  await page.context().setOffline(false);
});

test("by night the same sketch is in the night's inks; and it opens with its thought", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page);
  const drawing = days(page).getByRole("img", { name: "A sketch" }).first();
  await expect(drawing.locator("path").first()).toBeVisible();
  // The ink is a token, and the token has a night value: graphite, the first stroke's ink,
  // is the night's graphite and not the day's.
  const night = await drawing
    .locator("path")
    .first()
    .evaluate((path) => getComputedStyle(path).fill);
  expect(night).toBe(rgb(tokens.color["sketch-0"].night));
  expect(night).not.toBe(rgb(tokens.color["sketch-0"].day));

  await days(page)
    .locator(".thought", { hasText: "The house" })
    .getByRole("link", { name: "Open this thought" })
    .click();
  const sheet = page.getByRole("dialog", { name: "A thought" });
  await expect(sheet.getByRole("img", { name: "A sketch" }).locator("path")).toHaveCount(
    DESIGN_SKETCH.strokes.length,
  );
});
