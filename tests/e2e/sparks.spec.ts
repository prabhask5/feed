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
test.beforeEach(async () => {
  await db.query(
    "truncate fd_thoughts, fd_places, fd_settings, fd_tombstones, fd_applied_ops cascade",
  );
  // The owner's own cards go; the built-in deck stays.
  await db.query("delete from fd_prompts where not is_builtin");
});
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

test("prompt cards: off until chosen; a tap draws another; a thought keeps its card; cards are added and retired", async ({
  page,
}) => {
  await open(page);
  // Off by default: the composer says what it always says.
  await expect(page.locator(".composer .hint")).toHaveText("what’s on your mind");
  const settings = page.getByRole("dialog", { name: "Settings" });
  const card = page.locator(".composer .card");
  const shown = () => card.textContent();

  await page.getByRole("button", { name: "settings" }).click();
  await settings
    .getByRole("group", { name: "How often a card is shown" })
    .getByRole("button", { name: "always" })
    .click();
  await settings
    .getByLabel("A card of your own")
    .fill("What did the harbour look like this morning?");
  await settings.getByRole("button", { name: "add it" }).click();
  await expect(settings.locator("summary")).toHaveText("The deck: 201 cards, 0 retired");
  await settings.getByRole("button", { name: "close" }).click();
  await expect
    .poll(async () => (await db.query("select prompts from fd_settings")).rows)
    .toEqual([{ prompts: "always" }]);
  await expect
    .poll(async () => (await db.query("select text from fd_prompts where not is_builtin")).rows)
    .toEqual([{ text: "What did the harbour look like this morning?" }]);

  // A card is in the composer's hint, in the same room; the field is still named as it was.
  await expect(card).toBeVisible();
  const first = (await shown()) as string;
  expect(
    (await db.query("select count(*)::int as n from fd_prompts where text = $1", [first])).rows[0]
      .n,
  ).toBe(1);
  await card.click();
  await expect(card).not.toHaveText(first);
  const second = (await shown()) as string;

  // Written under a card, a thought keeps it, and shows it faintly.
  await stamp(page, "Grey, and very still.");
  await expect(thought(page, "Grey, and very still.").locator(".prompted")).toHaveText(second);
  await expect
    .poll(
      async () =>
        (
          await db.query(
            "select p.text from fd_thoughts t join fd_prompts p on p.id = t.prompt_id where t.body = 'Grey, and very still.'",
          )
        ).rows,
    )
    .toEqual([{ text: second }]);
  // There is always another; and a thought can go without one.
  await expect(card).toBeVisible();
  await expect(card).not.toHaveText(second);
  await page.getByRole("button", { name: "No card for this thought" }).click();
  await expect(card).toHaveCount(0);
  await stamp(page, "Nothing asked for this one.");
  await expect
    .poll(
      async () =>
        (
          await db.query(
            "select prompt_id from fd_thoughts where body = 'Nothing asked for this one.'",
          )
        ).rows,
    )
    .toEqual([{ prompt_id: null }]);
  await expect(thought(page, "Nothing asked for this one.").locator(".prompted")).toHaveCount(0);

  // The card now showing is retired: it is not shown again, here or after.
  await expect(card).toBeVisible();
  const unwanted = (await shown()) as string;
  await page.getByRole("button", { name: "settings" }).click();
  await settings.locator("summary").click();
  await settings.getByRole("button", { name: `Retire: ${unwanted}` }).click();
  await expect(settings.locator("summary")).toHaveText("The deck: 201 cards, 1 retired");
  await settings.getByRole("button", { name: "close" }).click();
  await expect(card).not.toHaveText(unwanted);
  for (let i = 0; i < 12; i++) {
    const before = (await shown()) as string;
    await card.click();
    await expect(card).not.toHaveText(before);
    expect(await shown()).not.toBe(unwanted);
  }
  await expect
    .poll(
      async () =>
        (await db.query("select cardinality(retired_prompts) as n from fd_settings")).rows,
    )
    .toEqual([{ n: 1 }]);
});
