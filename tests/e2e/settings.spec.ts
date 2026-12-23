// Settings, the part about this device and the passcode (specs 01 and 05): the theme, how
// soon the app locks, changing the passcode, and the devices that are signed in.
import pg from "pg";
import type { Page } from "@playwright/test";
import { clearLockout, ensureSetup, PASSCODE, stack } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
test.beforeEach(() => db.query("truncate fd_settings cascade"));
test.afterAll(() => db.end());

const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });
const lock = (page: Page) =>
  page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("fd-lock") as string) as {
        after: number | null;
        shape: { kind: string };
        asked: boolean;
      },
  );
/** Signs in on the sign-in screen, as the owner does, so that the device has its own lock. */
async function open(page: Page, passcode = PASSCODE): Promise<void> {
  clearLockout();
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await page.goto("/signin");
  await expect(page.getByRole("button", { name: "1", exact: true })).toBeEnabled();
  await page.keyboard.type(passcode);
  await expect(page.getByLabel("what’s on your mind")).toBeVisible();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  // (The offer of a passkey depends on the machine the browser runs on: answered here.)
  await page.evaluate(() =>
    localStorage.setItem(
      "fd-lock",
      JSON.stringify({ ...JSON.parse(localStorage.getItem("fd-lock") as string), asked: true }),
    ),
  );
  await page.getByRole("button", { name: "settings" }).click();
  await expect(settings(page).getByRole("group", { name: "Theme" })).toBeVisible();
}

test("the theme is the owner's: by the system, by day or by night, here at once and on the next opening", async ({
  page,
}) => {
  await open(page);
  const theme = settings(page).getByRole("group", { name: "Theme" });
  await expect(theme.getByRole("button", { name: "as the system" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  const paper = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--paper").trim(),
    );
  const day = await paper();

  await theme.getByRole("button", { name: "night" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "night");
  expect(await paper()).not.toBe(day);
  await expect
    .poll(async () => (await db.query("select theme from fd_settings")).rows)
    .toEqual([{ theme: "night" }]);
  // (The service worker first: WebKit reports its script as refused if the page is reloaded
  // while it is still being fetched. ARCHITECTURE.md § Outside programs.)
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 20_000 },
    )
    .toBe("activated");
  // Opened again it is night from the first paint: the attribute is there before the app runs.
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "night");
  await page.getByRole("button", { name: "settings" }).click();
  await expect(theme.getByRole("button", { name: "night" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await theme.getByRole("button", { name: "day" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "day");
  expect(await paper()).toBe(day);
  await theme.getByRole("button", { name: "as the system" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
});

test("how soon the app locks is chosen in Settings, and a device learns the choice made on another", async ({
  page,
  context,
}) => {
  await open(page);
  const after = settings(page).getByRole("group", { name: "Lock after" });
  await expect(after.getByRole("button", { name: "5 minutes" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await after.getByRole("button", { name: "an hour" }).click();
  expect((await lock(page)).after).toBe(3600);
  await expect
    .poll(async () => (await db.query("select lock_after_s from fd_settings")).rows)
    .toEqual([{ lock_after_s: 3600 }]);
  await after.getByRole("button", { name: "never" }).click();
  expect((await lock(page)).after).toBeNull();
  await expect
    .poll(async () => (await db.query("select lock_after_s from fd_settings")).rows)
    .toEqual([{ lock_after_s: null }]);
  // At once: a second window of the same browser, opened a moment later, is locked.
  await after.getByRole("button", { name: "at once" }).click();
  expect((await lock(page)).after).toBe(0);
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator(".cover .lock-dots")).toBeVisible();
  await other.close();
  await after.getByRole("button", { name: "5 minutes" }).click();
  await expect
    .poll(async () => (await db.query("select lock_after_s from fd_settings")).rows)
    .toEqual([{ lock_after_s: 300 }]);
  // Chosen on another device, it is this device's too the next time Settings is opened.
  await db.query("update fd_settings set lock_after_s = 60");
  await settings(page).getByRole("button", { name: "close" }).click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "settings" }).click();
  await expect(after.getByRole("button", { name: "a minute" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect((await lock(page)).after).toBe(60);
});

test("the passcode is changed in Settings: the old one is asked for, and the device's own lock learns the new one", async ({
  page,
  browser,
}) => {
  await open(page);
  const form = settings(page).getByRole("group", { name: "Change the passcode" });
  const change = async (current: string, next: string, confirm = next) => {
    await form.getByLabel("The passcode now").fill(current);
    await form.getByLabel("A new passcode", { exact: true }).fill(next);
    await form.getByLabel("The new passcode again").fill(confirm);
    await form.getByRole("button", { name: "change it" }).click();
  };
  const said = form.getByRole("status");
  const phrase = "paper boats in the gutter";
  try {
    await change("000000", phrase);
    await expect(said).toHaveText("That is not the passcode now.");
    await change(PASSCODE, phrase, "another thing");
    await expect(said).toHaveText("The two passcodes are not the same.");
    await change(PASSCODE, phrase);
    await expect(said).toHaveText(
      "The passcode is changed. Your other devices will ask for the new one.",
    );
    await expect(form.getByLabel("The passcode now")).toHaveValue("");
    // This device's lock is of the new passcode, and draws itself for a phrase.
    expect((await lock(page)).shape.kind).toBe("phrase");
    // Another browser signs in with the new one, and not with the old.
    const context = await browser.newContext();
    const fresh = await context.newPage();
    await fresh.goto("/signin");
    await fresh.getByLabel("your passcode").fill(phrase);
    await fresh.getByRole("button", { name: "Open" }).click();
    await expect(fresh).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await context.close();
  } finally {
    clearLockout();
    const session = await (await page.request.get("/api/v1/auth/session")).json();
    await page.request.post("/api/v1/auth/passcode/change", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      data: { current: phrase, passcode: PASSCODE, confirm: PASSCODE },
    });
  }
});

test("the devices that are signed in are listed; one can be signed out, or all of them", async ({
  page,
  browser,
}) => {
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await open(other);
  await settings(other).getByRole("button", { name: "close" }).click();
  await open(page);
  const devices = settings(page).getByRole("list", { name: "Signed-in devices" });
  // This one is named as this one, and has no way to sign itself out here.
  const mine = devices.getByRole("listitem").filter({ hasText: "this device" });
  await expect(mine).toHaveCount(1);
  await expect(mine.getByRole("button")).toHaveCount(0);
  const theirs = devices.getByRole("listitem").filter({ hasNotText: "this device" });
  const before = await theirs.count();
  expect(before).toBeGreaterThanOrEqual(1);
  // The other browser is signed out from here: its session ends at once.
  expect((await other.request.get("/api/v1/auth/session")).status()).toBe(200);
  // (Each in turn: the list is read again from the server after every one.)
  for (let left = before; left > 0; left--) {
    await theirs
      .first()
      .getByRole("button", { name: /^Sign out: / })
      .click();
    await expect(theirs).toHaveCount(left - 1);
  }
  await expect(theirs).toHaveCount(0);
  await expect
    .poll(async () => (await other.request.get("/api/v1/auth/session")).status())
    .toBe(401);
  expect((await page.request.get("/api/v1/auth/session")).status()).toBe(200);
  await otherContext.close();

  // Everywhere: this one too, which is taken to the passcode.
  await settings(page).getByRole("button", { name: "sign out everywhere" }).click();
  await settings(page).getByRole("button", { name: "yes, everywhere" }).click();
  await expect(page).toHaveURL(/\/signin/);
  expect((await page.request.get("/api/v1/auth/session")).status()).toBe(401);
});
