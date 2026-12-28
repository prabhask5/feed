// Settings and the pages behind them (specs 05, 08, 10 and 23).
import type pg from "pg";
import type { Locator, Page } from "@playwright/test";
import {
  asked,
  empty,
  emptyJournal,
  field,
  inStep,
  insert,
  offline,
  onServer,
  OWNER,
  paper,
  settings,
  settingsPage,
  sheet,
  slip,
  stage,
  still,
  toSettings,
  workerReady,
} from "../support/app.ts";
import { clearLockout, PASSCODE, writePhrase } from "../support/journal.ts";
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
        shape: { kind: string; length: number | null };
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
  await settingsPage(page)
    .getByLabel("Ask for it when you come back after")
    .selectOption("At once");
  expect((await lock(page)).after).toBe(0);
  const other = await context.newPage();
  await other.goto("/");
  await expect(sheet(other, "lock")).toBeVisible();
  await other.close();
  await settingsPage(page)
    .getByLabel("Ask for it when you come back after")
    .selectOption("An hour");
  await expect.poll(async () => (await row()).lock_after_s).toBe(3600);
  await inStep(page);
  await db.query("update fd_settings set lock_after_s = 60");
  await page.reload();
  await inStep(page);
  await page.reload();
  await expect.poll(async () => (await lock(page)).after).toBe(60);
});

test("the passcode is changed on its own squares, and the device’s own lock learns the new one", async ({
  page,
  browser,
}) => {
  await open(page);
  await toSettings(page, "Passcode");
  await settingsPage(page)
    .getByRole("button", { name: /^Change it/ })
    .click();
  await still(page);
  const pad = settingsPage(page);
  const asks = (what: string) =>
    expect(pad.getByRole("heading", { name: what, exact: true })).toBeVisible();
  const squares = (state: string) => expect(pad.locator(".slots")).toHaveAccessibleName(state);
  const longer = pad.getByRole("button", { name: /^Longer/ });
  const next = "27182818";
  let changed = false;
  try {
    await asks("Your passcode now");
    await expect(longer).toBeHidden();
    await page.keyboard.type("000000");
    await expect(pad).toContainText("Not that one.");
    await squares("0 of 6 digits");
    // With the keys on the page as well as with the keyboard's.
    for (const digit of PASSCODE)
      await pad.getByRole("button", { name: digit, exact: true }).click();
    await asks("A new one");
    await longer.click();
    await longer.click();
    await squares("0 of 8 digits");
    await page.keyboard.type(next);
    await asks("Once more");
    await squares("0 of 8 digits");
    // Another one the second time: from the start.
    await page.keyboard.type("11111111");
    await expect(pad).toContainText("That was another one. From the start.");
    await asks("A new one");
    await squares("0 of 6 digits");
    await longer.click();
    await longer.click();
    await page.keyboard.type(`${next}5`.slice(0, 7));
    await page.keyboard.press("Backspace");
    await squares("6 of 8 digits");
    await page.keyboard.type(next.slice(6));
    await asks("Once more");
    await squares("0 of 8 digits");
    await page.keyboard.type(next);
    await expect(slip(page)).toContainText("The passcode is changed.");
    changed = true;
    await expect(pad.getByLabel("Ask for it when you come back after")).toBeVisible();
    expect((await lock(page)).shape).toEqual({ kind: "digits", length: 8 });
    const context = await browser.newContext();
    const fresh = await context.newPage();
    await open(fresh, next);
    await context.close();
  } finally {
    clearLockout();
    const session = await (await page.request.get("/api/v1/auth/session")).json();
    if (changed)
      await page.request.post("/api/v1/auth/passcode/change", {
        headers: { Authorization: `Bearer ${session.access_token}` },
        data: { current: next, passcode: PASSCODE, confirm: PASSCODE },
      });
  }
});

test("a phrase from before lets its owner in once more, and a passcode is chosen then", async ({
  page,
}) => {
  const phrase = "paper boats in the gutter";
  await open(page);
  await writePhrase(phrase);
  try {
    // The device that is signed in stays so, and changes it in Settings.
    await page.evaluate(() => {
      const lock = JSON.parse(localStorage.getItem("fd-lock") as string);
      localStorage.setItem(
        "fd-lock",
        JSON.stringify({ ...lock, stale: true, shape: { kind: "phrase", length: null } }),
      );
    });
    await toSettings(page, "Passcode");
    await settingsPage(page)
      .getByRole("button", { name: /^Change it/ })
      .click();
    await still(page);
    await settingsPage(page).getByLabel("Your passcode now").fill(phrase);
    await page.keyboard.press("Enter");
    const choose = async (within: Locator, first: string) => {
      for (const asked of [first, "Once more"]) {
        await expect(within.getByRole("heading", { name: asked })).toBeVisible();
        await expect(within.locator(".slots")).toHaveAccessibleName("0 of 6 digits");
        await page.keyboard.type(PASSCODE);
      }
    };
    await choose(settingsPage(page), "A new one");
    await expect(slip(page)).toContainText("The passcode is changed.");
    expect((await lock(page)).shape).toEqual({ kind: "digits", length: 6 });

    // One that signs in with it is asked for a passcode before anything else. There is no key to send it.
    await writePhrase(phrase);
    await page.context().clearCookies();
    await page.goto("/signin");
    await expect(page.getByLabel("Your passcode")).toBeVisible();
    await expect(sheet(page, "lock").getByRole("button")).toHaveCount(0);
    await page.getByLabel("Your passcode").fill("paper boots");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Not that one.")).toBeVisible();
    await page.getByLabel("Your passcode").fill(phrase);
    await page.keyboard.press("Enter");
    await choose(page.locator(".renewing-sheet"), "Choose a passcode");
    await inStep(page);
    expect((await lock(page)).shape).toEqual({ kind: "digits", length: 6 });

    // And so is one that is locked with it.
    await writePhrase(phrase);
    await page.evaluate(() => {
      const lock = JSON.parse(localStorage.getItem("fd-lock") as string);
      localStorage.setItem(
        "fd-lock",
        JSON.stringify({ ...lock, after: 0, stale: true, shape: { kind: "phrase", length: null } }),
      );
    });
    await page.reload();
    await page.getByLabel("Your passcode").fill(phrase);
    await page.keyboard.press("Enter");
    await choose(page.locator(".renewing-sheet"), "Choose a passcode");
    await expect(field(page)).toBeVisible();
  } finally {
    clearLockout();
    await writePhrase(PASSCODE);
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
  const mine = list.getByRole("listitem").filter({ hasText: "Here now" });
  await expect(mine).toHaveCount(1);
  await expect(mine.getByRole("button")).toHaveCount(0);
  const theirs = list.getByRole("listitem").filter({ hasNotText: "Here now" });
  await expect(mine).toContainText("This one");
  // It is asked first, and staying changes nothing: with the key, Escape, or a touch beside it.
  const many = await theirs.count();
  const first = theirs.first().getByRole("button", { name: /^Sign out: / });
  for (const stay of [
    () => asked(page).getByRole("button", { name: "Stay" }).click(),
    () => page.keyboard.press("Escape"),
    () => page.locator(".asking-shade").click({ position: { x: 20, y: 60 } }),
  ]) {
    await first.click();
    await expect(asked(page)).toContainText(/^Sign out .+\?It has to sign in again to come back\./);
    await stay();
    await expect(asked(page)).toHaveCount(0);
    await expect(first).toBeFocused();
  }
  for (let left = many; left > 0; left--) {
    await first.click();
    await asked(page).getByRole("button", { name: "Sign out" }).click();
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
  await expect(other.locator(".slips")).toContainText(
    "You are signed out.Sign in to send 1 thing.",
    {
      timeout: 20_000,
    },
  );
  await elsewhere.close();

  await settingsPage(page).getByRole("button", { name: "Sign out everywhere" }).click();
  await asked(page).getByRole("button", { name: "Sign out" }).click();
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

test("signing out asks first, and says what would be lost", async ({ page, context }) => {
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
  const sure = asked(page);
  await expect(sure).toContainText("One change has not been sent yet, and would be lost.");
  await sure.getByRole("button", { name: "Stay" }).click();
  await expect(sure).toHaveCount(0);
  await context.setOffline(false);
  await inStep(page);
  expect(await onServer(db, "Only on this device")).toHaveLength(1);
});

test("signing out with no signal clears the device at once, and the server is told when there is", async ({
  page,
}) => {
  await open(page);
  await workerReady(page);
  await field(page).fill("Only here for now.");
  await page.getByRole("button", { name: "Print it" }).click();
  await inStep(page);
  await toSettings(page, "Devices");
  await offline(page, true);
  await settingsPage(page).getByRole("button", { name: "Sign out here" }).click();
  await asked(page).getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/signin\?left$/, { timeout: 20_000 });
  const databases = () =>
    page.evaluate(async () => (await indexedDB.databases()).map((each) => each.name));
  expect(await databases()).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("fd-lock"))).toBeNull();
  // Until the server knows, the device keeps itself out, though its cookie would still open the door.
  await page.goto("/paper");
  await expect(page).toHaveURL(/\/signin\?left$/);
  expect(await databases()).toEqual([]);

  const told = page.waitForResponse((answer) => answer.url().endsWith("/auth/signout"));
  await offline(page, false);
  expect((await told).status()).toBe(200);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("fd-left"))).toBeNull();
  expect((await page.request.get("/api/v1/auth/session")).status()).toBe(401);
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
  await expect(asked(page)).toContainText("Delete it for good?");
  await asked(page).getByRole("button", { name: "Delete it" }).click();
  await expect(settingsPage(page)).toContainText("Nothing here.");
  await inStep(page);
  expect((await onServer(db, "Thrown away")).map((each) => [each.body, each.deleted_at])).toEqual([
    ["Thrown away by mistake.", null],
  ]);
  await page.goto("/paper/2024-05-06");
  await expect(paper(page).locator(".lead")).toContainText("Thrown away by mistake.");
});

test("a place gets the owner’s own name, on the papers that are there already as well", async ({
  page,
}) => {
  const id = "0190a0c0-0000-7000-8000-00000000000a";
  await db.query(
    `insert into fd_places (id, user_id, name, lat, lng, source) values ($1, ${OWNER}, 'Leith', 55.9756, -3.1703, 'device')`,
    [id],
  );
  await insert(db, "By the water.", "2024-05-06T10:00:00Z", { place_id: id });
  await open(page);
  await page.goto("/paper/2024-05-06");
  await expect(paper(page).locator(".lead")).toContainText("Leith");
  await toSettings(page, "Places");
  await settingsPage(page).getByRole("button", { name: "Rename: Leith" }).click();
  const name = settingsPage(page).getByRole("textbox", { name: "A name for Leith" });
  await expect(name).toBeFocused();
  await name.fill("The old harbour");
  await settingsPage(page).getByRole("button", { name: "Keep" }).click();
  await expect(settingsPage(page).getByRole("list", { name: "Places" })).toContainText(
    "The old harbour",
  );
  for (const _ of ["Settings", "Papers", "the paper"]) {
    await page.goBack();
    await still(page);
  }
  await expect(paper(page).locator(".lead")).toContainText("The old harbour");
});

test("the connection shows what goes over the wire, and that Supabase tells of changes", async ({
  page,
  context,
}) => {
  await open(page);
  await toSettings(page, "Connection");
  const connection = settingsPage(page);
  const dial = (name: string) => connection.locator(".dials > div", { hasText: name });
  await expect(dial("Database")).toContainText("Answers");
  await expect(dial("Live updates")).toContainText("Listening", { timeout: 20_000 });
  await expect(dial("To send")).toContainText("Nothing");
  const tape = connection.getByRole("region", { name: "The last requests" }).getByRole("listitem");
  await expect(tape.filter({ hasText: "fd_pull" }).first()).toContainText("200");
  // One that comes from somewhere else is heard of, and is asked for.
  const before = await tape.count();
  await insert(db, "Written on another device.", new Date().toISOString());
  await expect(dial("Live updates")).toContainText(/[1-9]\d* heard, last/, { timeout: 20_000 });
  await expect.poll(() => tape.count()).toBeGreaterThan(before);
  await expect(connection.locator(".facts > div", { hasText: "Thoughts" })).toContainText("1");

  await context.setOffline(true);
  await expect(dial("Database")).toContainText("No signal");
  await expect(connection.locator(".wire")).toHaveAttribute("data-away", "");
  await context.setOffline(false);
  await expect(dial("Database")).toContainText("Answers");
});

test("the connection is tested one thing at a time, and the tables are brought up to date", async ({
  page,
}) => {
  await open(page);
  await toSettings(page, "Connection");
  const connection = settingsPage(page);
  const fact = (name: string) => connection.locator(".facts > div", { hasText: name });
  await expect(fact("From your server")).toContainText(/Answers in \d+ ms/);
  await expect(fact("Its tables")).toContainText("the newest");
  await connection.getByRole("button", { name: "Test it" }).click();
  await expect(connection.getByRole("status")).toHaveText("All of it works.", { timeout: 30_000 });
  await expect(connection.locator(".checks li[data-done]")).toHaveCount(5);
  await connection.getByRole("button", { name: "Update the tables" }).click();
  await expect(connection.getByRole("status")).toHaveText("The tables were up to date already.");
  await expect(connection.locator(".checks li[data-done]")).toHaveCount(0);
});

test("a report of the connection can be copied, and there is no key and no thought in it", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Only Chromium lets a test read what was copied.");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await insert(db, "Nobody’s business.", new Date().toISOString());
  await open(page);
  await inStep(page);
  await toSettings(page, "Connection");
  const connection = settingsPage(page);
  await expect(connection.locator(".say").first()).toContainText("All is well.", {
    timeout: 20_000,
  });
  await connection.getByRole("button", { name: "Copy a report" }).click();
  await expect(connection.getByRole("status")).toContainText("The report is copied.");
  const report = await page.evaluate(() => navigator.clipboard.readText());
  expect(report).toContain("All is well.");
  expect(report).toMatch(/Tables: +version \d+ of \d+/);
  expect(report).toMatch(/Thoughts: +1/);
  expect(report).not.toContain("Nobody");
  expect(report).not.toMatch(/eyJ|fd_[\w-]{20}|Bearer|apikey/);
});

test("About says which Feed this is, and leads to the API and the source", async ({ page }) => {
  await open(page);
  await toSettings(page);
  const { version } = await (await page.request.get("/api/v1/instance")).json();
  await expect(settings(page).getByRole("button", { name: /^About/ })).toContainText(
    `Version ${version}, API`,
  );
  await settings(page)
    .getByRole("button", { name: /^About/ })
    .click();
  await expect(settingsPage(page).locator(".facts")).toHaveText(`Version${version}`);
  const api = settingsPage(page).getByRole("link", { name: /^The API/ });
  const described = await page.request.get((await api.getAttribute("href")) as string);
  expect(await described.json()).toMatchObject({ openapi: expect.any(String), info: { version } });
  await expect(settingsPage(page).getByRole("link", { name: /^The source/ })).toHaveAttribute(
    "href",
    "https://github.com/prabhask5/feed",
  );
});

test("the wire is looked at only while its page is", async ({ page }) => {
  await open(page);
  await toSettings(page, "Connection");
  const looks = () =>
    page.evaluate(async () => {
      let many = 0;
      const tabs = new BroadcastChannel("feed-sync");
      tabs.onmessage = (event: MessageEvent<{ kind: string }>) => {
        if (event.data.kind === "look") many++;
      };
      await new Promise((done) => setTimeout(done, 2500));
      tabs.close();
      return many;
    });
  expect(await looks()).toBeGreaterThan(0);
  await settingsPage(page).getByRole("button", { name: "Settings" }).click();
  await expect(settings(page)).toBeVisible();
  await still(page);
  expect(await looks()).toBe(0);
});
