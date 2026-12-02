// Sparks (spec 13): answering an earlier thought, and words handed to the composer from
// outside the app.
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
test.beforeEach(() =>
  db.query("truncate fd_thoughts, fd_places, fd_settings, fd_tombstones, fd_applied_ops cascade"),
);
test.afterAll(() => db.end());

const field = (page: Page) => page.getByLabel("what’s on your mind");
const thought = (page: Page, words: string) => page.locator(".days .thought", { hasText: words });
const sheet = (page: Page) => page.getByRole("dialog", { name: "A thought" });
async function open(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await signIn(page);
  await page.goto("/");
  await expect(field(page)).toBeFocused();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
}
async function stamp(page: Page, body: string): Promise<void> {
  await field(page).fill(body);
  await field(page).press("ControlOrMeta+Enter");
  await expect(thought(page, body)).toBeVisible();
}
const onServer = async (body: string) =>
  (await db.query("select id, reply_to from fd_thoughts where body = $1", [body])).rows[0];

test("a thought is answered from its sheet: the answer keeps the link, says what it answers, and both show the thread", async ({
  page,
}) => {
  await open(page);
  await stamp(page, "Is the heron always there at dusk?");
  await thought(page, "Is the heron").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "reply" }).click();
  // The composer says what is being answered, in the room of its hint, and has the cursor.
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator(".answering-hint")).toContainText("answering");
  await expect(page.locator(".answering-hint")).toContainText("Is the heron always there at dusk?");
  await expect(field(page)).toBeFocused();
  await stamp(page, "It was, three evenings running.");
  await expect(page.locator(".answering-hint")).toHaveCount(0);
  await expect(thought(page, "It was, three evenings").locator(".answering")).toContainText(
    "Is the heron always there at dusk?",
  );
  await expect
    .poll(async () => (await onServer("It was, three evenings running."))?.reply_to)
    .toBe((await onServer("Is the heron always there at dusk?")).id);

  // Each end of the thread shows the other.
  await thought(page, "It was, three evenings")
    .getByRole("link", { name: "Open this thought" })
    .click();
  await expect(sheet(page).getByRole("list", { name: "Its thread" })).toContainText("answering");
  await sheet(page).getByRole("list", { name: "Its thread" }).getByRole("link").click();
  await expect(sheet(page).getByRole("list", { name: "Its thread" })).toContainText("answered by");
  await expect(sheet(page).locator(".body")).toHaveText("Is the heron always there at dusk?");

  // Answering can be called off: the next thought answers nothing.
  await sheet(page).getByRole("button", { name: "reply" }).click();
  await page.getByRole("button", { name: "Not answering it" }).click();
  await expect(page.locator(".answering-hint")).toHaveCount(0);
  await stamp(page, "Nothing to do with herons.");
  await expect
    .poll(async () => await onServer("Nothing to do with herons."))
    .toMatchObject({ reply_to: null });
  await expect(thought(page, "Nothing to do with herons.").locator(".answering")).toHaveCount(0);
});

test("a thought met again on this day can be answered from there", async ({ page }) => {
  const now = new Date();
  const lastYear = `${now.getFullYear() - 1}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  await db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz) select gen_random_uuid(), id, 'A year ago I wondered about this.', $1::timestamptz, 'UTC' from auth.users where email = 'owner@feed.local'`,
    [`${lastYear} 12:00+00`],
  );
  await open(page);
  await page.goto("/explore?door=today", { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "answer this" }).click();
  await expect(page.locator(".answering-hint")).toContainText("A year ago I wondered about this.");
  // The address is the journal's again: opened once more, nothing is being answered.
  expect(new URL(page.url()).search).toBe("");
  await stamp(page, "And now I know.");
  await expect
    .poll(async () => (await onServer("And now I know."))?.reply_to)
    .toBe((await onServer("A year ago I wondered about this.")).id);
});

test("/new?text= opens the composer with the words in it, not yet stamped", async ({ page }) => {
  await open(page);
  await page.goto(`/new?text=${encodeURIComponent("Shared from elsewhere: a line & a half.")}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(field(page)).toHaveValue("Shared from elsewhere: a line & a half.");
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/");
  expect((await db.query("select count(*)::int as n from fd_thoughts")).rows[0].n).toBe(0);
  await field(page).press("ControlOrMeta+Enter");
  await expect(thought(page, "Shared from elsewhere")).toBeVisible();
  // With nothing handed over, /new is the journal.
  await page.goto("/new", { waitUntil: "domcontentloaded" });
  await expect(field(page)).toHaveValue("");
});
