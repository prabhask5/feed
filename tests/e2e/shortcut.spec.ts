// The iOS Shortcut's request (spec 13, docs/shortcut.md): a token is made in Settings and
// shown once, another program writes a thought with it, the thought reaches the app, and a
// revoked token is refused.
import pg from "pg";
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
const empty = async () => {
  await db.query("truncate fd_thoughts, fd_places, fd_tombstones, fd_applied_ops cascade");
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
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await signIn(page);
  await page.goto("/");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  const settings = page.getByRole("dialog", { name: "Settings" });
  await page.getByRole("button", { name: "settings" }).click();
  await settings.getByLabel("A name for a new token").fill("my Shortcut");
  await settings.getByRole("button", { name: "make a token" }).click();
  const token = (await settings.getByLabel("The new token").textContent()) as string;
  expect(token).toMatch(/^fd_[\w-]{43}$/);
  const listed = settings.getByRole("list", { name: "API tokens" }).getByRole("listitem");
  await expect(listed).toHaveText([
    new RegExp(`^my Shortcut \\(${token.slice(0, 7)}…, never used\\)`),
  ]);
  await settings.getByRole("button", { name: "close" }).click();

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
  const show = page.getByRole("button", { name: /from another device: show/ });
  const arrived = page.locator(".days .thought", { hasText: "Said to Siri on the way home." });
  await expect
    .poll(
      async () => {
        if (await show.isVisible()) await show.click({ timeout: 1000 }).catch(() => {});
        return arrived.count();
      },
      { timeout: 40_000 },
    )
    .toBe(1);

  // The token has been used; revoked, it is refused at once.
  await page.getByRole("button", { name: "settings" }).click();
  await expect(
    settings.getByRole("list", { name: "API tokens" }).getByRole("listitem"),
  ).toContainText(["last used"]);
  await settings.getByRole("button", { name: "Revoke: my Shortcut" }).click();
  await expect(settings.getByRole("list", { name: "API tokens" })).toHaveCount(0);
  const refused = await shortcut.post("/api/v1/thoughts", { data: { body: "After.", tz: "UTC" } });
  expect(refused.status()).toBe(401);
  expect((await db.query("select count(*)::int as n from fd_thoughts")).rows[0].n).toBe(1);
  await shortcut.dispose();
});
