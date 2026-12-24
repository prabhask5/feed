// Settings and the pages behind them (specs 05, 08, 10 and 23).
import type pg from "pg";
import type { Page } from "@playwright/test";
import {
  empty,
  emptyJournal,
  inStep,
  insert,
  onServer,
  paper,
  settings,
  settingsPage,
  sheet,
  stage,
  still,
  toSettings,
} from "../support/app.ts";
import { clearLockout, PASSCODE } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.beforeEach(() => empty(db));
test.afterAll(() => db.end());

const lock = (page: Page) =>
  page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("fd-lock") as string) as {
        after: number | null;
        shape: { kind: string };
      },
  );
/** Signs in on the sign-in screen, as the owner does, so that the device has its own lock. */
async function open(page: Page, passcode = PASSCODE): Promise<void> {
  clearLockout();
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await page.goto("/signin");
  await expect(page.locator(".keys")).not.toHaveAttribute("data-resting");
  await page.keyboard.type(passcode);
  await inStep(page);
  await still(page);
  // (The offer of a passkey depends on the machine the browser runs on: answered here.)
  await page.evaluate(() =>
    localStorage.setItem(
      "fd-lock",
      JSON.stringify({ ...JSON.parse(localStorage.getItem("fd-lock") as string), asked: true }),
    ),
  );
}
const row = async () => (await db.query("select * from fd_settings")).rows[0] ?? {};

test("the night edition follows the device until it is switched by hand, and is the same everywhere", async ({
  page,
  browser,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await open(page);
  const colour = () => settings(page).evaluate((at) => getComputedStyle(at).backgroundColor);
  await toSettings(page);
  const night = settings(page).getByRole("switch", { name: "Night edition" });
  await expect(night).not.toBeChecked();
  const day = await colour();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(night).toBeChecked();
  await still(page);
  expect(await colour()).not.toBe(day);
  // By hand, it is the owner's: here, on the server, and from the first paint of the next opening.
  await night.click();
  await expect(stage(page)).toHaveAttribute("data-theme", "day");
  await still(page);
  await expect.poll(async () => (await row()).theme).toBe("day");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "day");
  await expect(night).not.toBeChecked();
  const context = await browser.newContext({ colorScheme: "dark" });
  const other = await context.newPage();
  await open(other);
  await expect(stage(other)).toHaveAttribute("data-theme", "day");
  await context.close();
  // Switched to what the device says, it follows the device again.
  await night.click();
  await expect.poll(async () => (await row()).theme).toBe("system");
});

test("the lock is switched in one place and timed in another, and a device learns what another chose", async ({
  page,
  context,
}) => {
  await open(page);
  await toSettings(page);
  const on = settings(page).getByRole("switch", { name: "Lock" });
  // Off, until the owner wants it.
  await expect(on).toBeEnabled();
  await expect(on).not.toBeChecked();
  expect((await lock(page)).after).toBeNull();
  await on.click();
  expect((await lock(page)).after).toBe(300);
  await expect.poll(async () => (await row()).lock_after_s).toBe(300);
  await on.click();
  expect((await lock(page)).after).toBeNull();
  await expect.poll(async () => (await row()).lock_after_s).toBeNull();
  await on.click();
  await settings(page)
    .getByRole("button", { name: /^Passcode/ })
    .click();
  await still(page);
  await settingsPage(page).getByLabel("Ask for it after").selectOption("At once");
  expect((await lock(page)).after).toBe(0);
  const other = await context.newPage();
  await other.goto("/");
  await expect(sheet(other, "lock")).toBeVisible();
  await other.close();
  await settingsPage(page).getByLabel("Ask for it after").selectOption("An hour");
  await expect.poll(async () => (await row()).lock_after_s).toBe(3600);
  await inStep(page);
  await db.query("update fd_settings set lock_after_s = 60");
  await page.reload();
  await inStep(page);
  await page.reload();
  await expect.poll(async () => (await lock(page)).after).toBe(60);
});

test("the passcode is changed: the old one is asked for, and the device’s own lock learns the new one", async ({
  page,
  browser,
}) => {
  await open(page);
  await toSettings(page, "Passcode");
  const form = settingsPage(page);
  const change = async (current: string, next: string) => {
    await form.getByLabel("The passcode now", { exact: true }).fill(current);
    await form.getByLabel("A new one", { exact: true }).fill(next);
    await form.getByRole("button", { name: "Change it" }).click();
  };
  const phrase = "paper boats in the gutter";
  try {
    await change("000000", phrase);
    await expect(form.getByRole("status")).toHaveText("That is not the passcode now.");
    await change(PASSCODE, "12");
    await expect(form.getByRole("status")).not.toHaveText("");
    // What is typed can be looked at before it is the only way in.
    await form.getByLabel("A new one", { exact: true }).fill(phrase);
    await form.getByRole("button", { name: "Show: A new one" }).click();
    await expect(form.getByLabel("A new one", { exact: true })).toHaveAttribute("type", "text");
    await change(PASSCODE, phrase);
    await expect(form.getByRole("status")).toHaveText(
      "Changed. Your other devices will ask for the new one.",
    );
    expect((await lock(page)).shape.kind).toBe("phrase");
    const context = await browser.newContext();
    const fresh = await context.newPage();
    await fresh.goto("/signin");
    await fresh.getByLabel("Your passcode").fill(phrase);
    await fresh.getByRole("button", { name: "Open" }).click();
    await inStep(fresh);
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
  await db.query("delete from fd_devices");
  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await open(other);
  await open(page);
  await toSettings(page, "Devices");
  const list = settingsPage(page).getByRole("list", { name: "Signed-in devices" });
  const mine = list.getByRole("listitem").filter({ hasText: "This one" });
  await expect(mine).toHaveCount(1);
  await expect(mine.getByRole("button")).toHaveCount(0);
  const theirs = list.getByRole("listitem").filter({ hasNotText: "This one" });
  for (let left = await theirs.count(); left > 0; left--) {
    await theirs
      .first()
      .getByRole("button", { name: /^Sign out: / })
      .click();
    await expect(theirs).toHaveCount(left - 1);
  }
  await expect
    .poll(async () => (await other.request.get("/api/v1/auth/session")).status())
    .toBe(401);
  // Opened again, the one that was signed out keeps what is written on it, and asks to be signed in.
  await other.reload();
  await expect(stage(other)).toHaveAttribute("data-sync", "done");
  await other.getByRole("textbox", { name: "Your thought" }).fill("Kept on the other one.");
  await other.getByRole("button", { name: "Print it" }).click();
  await expect(other.locator(".slips")).toContainText("Sign in to send one thought", {
    timeout: 20_000,
  });
  await elsewhere.close();

  await settingsPage(page).getByRole("button", { name: "Sign out everywhere" }).click();
  await settingsPage(page)
    .getByRole("group", { name: "Are you sure?" })
    .getByRole("button", { name: "Sign out", exact: true })
    .click();
  await expect(page).toHaveURL(/\/signin$/, { timeout: 20_000 });
  expect((await page.request.get("/api/v1/auth/session")).status()).toBe(401);
  // Nothing of the journal is left on the device.
  expect(
    await page.evaluate(async () => ({
      databases: (await indexedDB.databases()).map((each) => each.name),
      lock: localStorage.getItem("fd-lock"),
      caches: (await caches.keys()).filter((name) => name.startsWith("feed-")),
    })),
  ).toEqual({ databases: [], lock: null, caches: [] });
});

test("signing out says what would be lost, and asks twice", async ({ page, context }) => {
  await open(page);
  await toSettings(page, "Devices");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Settings" }).click();
  await still(page);
  await page.keyboard.press("n");
  await still(page);
  await page.getByRole("textbox", { name: "Your thought" }).fill("Only on this device.");
  await page.getByRole("button", { name: "Print it" }).click();
  await toSettings(page, "Devices");
  await settingsPage(page).getByRole("button", { name: "Sign out here" }).click();
  const sure = settingsPage(page).getByRole("group", { name: "Are you sure?" });
  await expect(sure).toContainText("One change has not been sent yet, and would be lost.");
  await sure.getByRole("button", { name: "Stay" }).click();
  await expect(sure).toHaveCount(0);
  await context.setOffline(false);
  await inStep(page);
  expect(await onServer(db, "Only on this device")).toHaveLength(1);
});

test("what was thrown away is kept for thirty days, and is brought back or deleted for good", async ({
  page,
}) => {
  await insert(db, "Thrown away by mistake.", "2024-05-06T10:00:00Z", { deleted_at: new Date() });
  await insert(db, "Thrown away on purpose.", "2024-05-06T11:00:00Z", {
    deleted_at: new Date(Date.now() - 3 * 86_400_000),
  });
  await open(page);
  await toSettings(page, "Thrown away");
  const kept = settingsPage(page).getByRole("list", { name: "Thrown away" }).getByRole("listitem");
  await expect(kept).toHaveCount(2);
  await expect(kept.nth(1)).toContainText("27 days left");
  await kept.nth(0).getByRole("button", { name: "Bring back" }).click();
  await expect(kept).toHaveCount(1);
  await kept.getByRole("button", { name: "Delete for good" }).click();
  await kept.getByRole("button", { name: "Press again to delete" }).click();
  await expect(settingsPage(page)).toContainText("Nothing here.");
  await inStep(page);
  expect((await onServer(db, "Thrown away")).map((each) => [each.body, each.deleted_at])).toEqual([
    ["Thrown away by mistake.", null],
  ]);
  await page.goto("/paper/2024-05-06");
  await expect(paper(page).locator(".lead")).toContainText("Thrown away by mistake.");
});
