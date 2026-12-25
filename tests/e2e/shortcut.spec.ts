// The iOS Shortcut's request (spec 13, docs/shortcut.md): a token is made in Settings and
// shown once, another program writes a thought with it, the thought reaches the app, and a
// revoked token is refused.
import pg from "pg";
import { empty as emptied, inStep, open, paper, settingsPage, toSettings } from "../support/app.ts";
import { ensureSetup, stack } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
const empty = async () => {
  await emptied(db);
  await db.query("delete from fd_api_tokens where name = 'my Shortcut'");
};
test.beforeEach(empty);
test.afterAll(async () => {
  await empty();
  await db.end();
});

test("a token made in Settings lets the Shortcut write a thought, which reaches the app; revoked, it is refused", async ({
  page,
  playwright,
  baseURL,
}) => {
  test.slow();
  await open(page);
  await toSettings(page, "Write from anywhere");
  const own = settingsPage(page);
  await own.getByLabel("What is the new one for?").fill("my Shortcut");
  await own.getByRole("button", { name: "Make a token" }).click();
  const token = (await own
    .getByRole("group", { name: "The new token" })
    .locator("code")
    .textContent()) as string;
  expect(token).toMatch(/^fd_[\w-]{43}$/);
  const listed = own.getByRole("list", { name: "Tokens" }).getByRole("listitem");
  // It is a coupon, shown this once; from the next time on it is one of the list.
  await expect(listed).toHaveCount(0);
  await page.goto("/settings/write-from-anywhere");
  await expect(listed).toContainText([`${token.slice(0, 7)}…, never used`]);
  await expect(own.getByRole("group", { name: "The new token" })).toHaveCount(0);
  await page.goto("/paper");
  await inStep(page);

  // The request of docs/shortcut.md, from a program that has nothing but the token.
  const shortcut = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Authorization: `Bearer ${token}` },
  });
  const sent = await shortcut.post("/api/v1/thoughts", {
    data: {
      body: "Said to Siri on the way home. #shortcut",
      tz: "Europe/London",
      source: "shortcut",
      lat: 51.50735,
      lng: -0.12776,
    },
  });
  expect(sent.status()).toBe(201);
  expect(await sent.json()).toMatchObject({
    source: "shortcut",
    lat: 51.50735,
    lng: -0.12776,
    tags: ["shortcut"],
  });
  // It reaches the app without anything being done there.
  await expect(paper(page).locator(".lead")).toContainText("Said to Siri on the way home.", {
    timeout: 40_000,
  });

  // The token has been used; stopped, it is refused at once.
  await toSettings(page, "Write from anywhere");
  await expect(listed).toContainText(["used today"]);
  await own.getByRole("button", { name: "Stop it: my Shortcut" }).click();
  await expect(listed).toHaveCount(0);
  const refused = await shortcut.post("/api/v1/thoughts", { data: { body: "After.", tz: "UTC" } });
  expect(refused.status()).toBe(401);
  expect((await db.query("select count(*)::int as n from fd_thoughts")).rows[0].n).toBe(1);
  await shortcut.dispose();
});
