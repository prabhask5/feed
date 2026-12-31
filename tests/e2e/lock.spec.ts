// The lock of the app (spec 05): on the device, by the device, with or without a network.
import type { BrowserContext, Page } from "@playwright/test";
import type pg from "pg";
import { clearLockout, PASSCODE, post } from "../support/journal.ts";
import {
  emptyJournal,
  insert,
  inStep,
  isWide,
  OWNER,
  paper,
  sheet,
  still,
} from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  // With the lock on, and nothing else chosen in the settings, whatever ran before.
  db = await emptyJournal(playwright, baseURL);
  await db.query(`insert into fd_settings (user_id, lock_after_s) values (${OWNER}, 300)`);
});
test.afterAll(() => db.end());
test.beforeEach(async () => {
  clearLockout();
  await db.query("update fd_settings set lock_after_s = 300");
});

const key = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const home = (page: Page) => page.getByRole("textbox", { name: "Your thought" });
const pad = (page: Page) => sheet(page, "lock").locator(".slots");
const said = (page: Page) => sheet(page, "lock").locator(".lock-said");
const awake = (page: Page) => expect(page.locator(".keys")).not.toHaveAttribute("data-resting");

/** Signs in on the sign-in screen, as the owner does: the device then has its own verifier. */
async function signIn(page: Page): Promise<void> {
  await page.goto("/signin");
  await awake(page);
  await page.keyboard.type(PASSCODE);
  await inStep(page);
  await still(page);
}

const kept = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("fd-lock") ?? "null"));
/** How soon the lock asks. It is the journal's own setting, and the device hears of it. */
async function asksAfter(page: Page, seconds: number | null): Promise<void> {
  await db.query("update fd_settings set lock_after_s = $1", [seconds]);
  await expect.poll(async () => (await kept(page)).after, { timeout: 40_000 }).toBe(seconds);
}
/** As if the app was last on screen so many minutes ago. */
const lastSeen = (page: Page, minutes: number) =>
  page.evaluate(
    (ago) => localStorage.setItem("fd-lock-seen", String(Date.now() - ago * 60_000)),
    minutes,
  );
/**
 * A new page that opens as if the app was last on screen so many minutes ago. The moment is
 * set as the page starts, because the pages already open go on saying that they are seen.
 */
const seenOnNextLoad = (page: Page, minutes: number) =>
  page.addInitScript((ago) => {
    if (sessionStorage.getItem("opened-late")) return;
    sessionStorage.setItem("opened-late", "1");
    localStorage.setItem("fd-lock-seen", String(Date.now() - ago * 60_000));
  }, minutes);

async function openAfter(context: BrowserContext, minutes: number): Promise<Page> {
  const page = await context.newPage();
  await seenOnNextLoad(page, minutes);
  await page.goto("/");
  return page;
}

/** The app goes to the background, or comes back. */
const visibility = (page: Page, state: "hidden" | "visible") =>
  page.evaluate((to) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => to });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

test("opened again within the timeout the app is open; after it, locked, with nothing behind the lock in the page", async ({
  page,
  context,
}) => {
  await signIn(page);
  expect(await kept(page)).toMatchObject({
    after: 300,
    shape: { kind: "digits", length: 6 },
    stale: false,
    fails: 0,
  });
  expect((await kept(page)).verifier).toMatch(/^\$argon2id\$/);
  expect(JSON.stringify(await kept(page))).not.toContain(PASSCODE);

  const soon = await openAfter(context, 4);
  await expect(home(soon)).toBeVisible();
  await expect(soon.locator(".cover")).toBeHidden();
  await soon.close();

  const later = await openAfter(context, 6);
  await expect(pad(later)).toHaveAccessibleName("0 of 6 digits");
  // What is behind the lock is not hidden: it is not there. The blank page is blank.
  await expect(paper(later)).toHaveCount(0);
  await expect(home(later)).toBeHidden();
  await expect(later.locator(".stage > [data-view] textarea")).toHaveValue("");

  await later.keyboard.type(PASSCODE);
  await expect(home(later)).toBeVisible();
  await expect(later.locator(".cover")).toBeHidden();
  await later.close();

  // Whatever it is opened at, the lock comes first, and the address after it.
  const inside = await context.newPage();
  await seenOnNextLoad(inside, 6);
  await inside.goto("/papers");
  await expect(pad(inside)).toBeVisible();
  await inside.keyboard.type(PASSCODE);
  await expect(sheet(inside, "papers")).toBeVisible();
});

test("the lock opens with no network, and asks the network nothing", async ({ page, context }) => {
  await signIn(page);
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 20_000 },
    )
    .toBe("activated");
  await seenOnNextLoad(page, 30);
  await context.setOffline(true);
  await page.reload();
  await expect(pad(page)).toBeVisible();
  await expect(paper(page)).toHaveCount(0);

  await page.keyboard.type("000000");
  await expect(said(page)).toHaveText("Not that one.");
  await page.keyboard.type(PASSCODE);
  await expect(home(page)).toBeVisible();
  await context.setOffline(false);
});

test("out of sight the cover goes on; back within the timeout it comes off, and after it the app is locked", async ({
  page,
}) => {
  await signIn(page);
  await visibility(page, "hidden");
  await expect(page.locator(".cover")).toBeVisible();
  await visibility(page, "visible");
  await expect(page.locator(".cover")).toBeHidden();
  await expect(home(page)).toBeVisible();

  await visibility(page, "hidden");
  await lastSeen(page, 6);
  await visibility(page, "visible");
  await expect(pad(page)).toBeVisible();
  await expect(paper(page)).toHaveCount(0);
  for (const digit of PASSCODE) await key(page, digit).click();
  await expect(home(page)).toBeVisible();
});

test("on a computer the blank page opens beside whatever the lock was before", async ({
  page,
  context,
}) => {
  test.skip(!isWide(page), "On a phone there is one sheet at a time");
  await signIn(page);
  await asksAfter(page, 300);
  const later = await context.newPage();
  await seenOnNextLoad(later, 60);
  await later.goto("/papers");
  await expect(later.locator(".lock-sheet")).toBeVisible();
  await later.evaluate(() => {
    const seen: boolean[] = [];
    Object.assign(window, { __seen: seen });
    const look = () => {
      const beside = document.querySelector<HTMLElement>('.stage > [data-view="write"]');
      if (document.querySelector(".air .folding")) seen.push(beside?.hidden === false);
      requestAnimationFrame(look);
    };
    look();
  });
  await later.keyboard.type(PASSCODE);
  await expect(sheet(later, "papers")).toBeVisible();
  await still(later);
  const seen = await later.evaluate(() => (window as unknown as { __seen: boolean[] }).__seen);
  expect(seen.length).toBeGreaterThan(3);
  expect(seen).not.toContain(false);
});

test("words begun and not printed are off the page while it is locked, and on it again after", async ({
  page,
}) => {
  await signIn(page);
  await home(page).fill("Begun, and private.");
  await visibility(page, "hidden");
  await lastSeen(page, 6);
  await visibility(page, "visible");
  await expect(pad(page)).toBeVisible();
  await expect(page.locator(".stage > [data-view] textarea")).toHaveValue("");
  await page.keyboard.type(PASSCODE);
  await expect(home(page)).toHaveValue("Begun, and private.");
  await expect(home(page)).toBeVisible();
  await home(page).fill("");
  await page.waitForTimeout(500);
});

test("a correction that is being written is off the page while it is locked, and goes on after", async ({
  page,
}) => {
  await db.query("delete from fd_thoughts");
  const id = await insert(db, "As it was.", new Date());
  await signIn(page);
  await page.goto(`/t/${id}`);
  const story = sheet(page, "story");
  await story.getByRole("button", { name: "Edit" }).click();
  await story.getByRole("textbox").fill("Begun, and private.");
  await visibility(page, "hidden");
  await lastSeen(page, 6);
  await visibility(page, "visible");
  await expect(pad(page)).toBeVisible();
  await expect(page.getByText("Begun, and private.")).toHaveCount(0);
  await page.keyboard.type(PASSCODE);
  await expect(story.getByRole("textbox")).toHaveValue("Begun, and private.");
  await still(page);
  await story.getByRole("button", { name: "Leave it as it was" }).click();
  await expect(story.getByRole("heading")).toContainText("As it was.");
});

test("going back under the lock leads there when it is opened", async ({ page }) => {
  await signIn(page);
  await page.goto("/papers");
  await expect(sheet(page, "papers")).toBeVisible();
  await still(page);
  await sheet(page, "papers").getByRole("button", { name: "Settings" }).click();
  await expect(sheet(page, "settings")).toBeVisible();
  await still(page);
  await visibility(page, "hidden");
  await lastSeen(page, 6);
  await visibility(page, "visible");
  await expect(pad(page)).toBeVisible();
  await page.goBack();
  await expect(pad(page)).toBeVisible();
  await page.keyboard.type(PASSCODE);
  await expect(sheet(page, "papers")).toBeVisible();
  await still(page);
});

test("the timeout is the owner's: at once, or never", async ({ page, context }) => {
  await signIn(page);
  await asksAfter(page, 0);
  const atOnce = await context.newPage();
  await atOnce.goto("/");
  await expect(pad(atOnce)).toBeVisible();
  await atOnce.close();

  await asksAfter(page, null);
  const never = await openAfter(context, 60 * 24 * 30);
  await expect(home(never)).toBeVisible();
});

test("five wrong passcodes make the device wait, and it goes on waiting when opened again", async ({
  page,
  context,
}) => {
  await signIn(page);
  await asksAfter(page, 0);
  const locked = await context.newPage();
  await locked.goto("/");
  await expect(pad(locked)).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await locked.keyboard.type("000000");
    await expect(said(locked)).toHaveText("Not that one.");
    await expect(pad(locked)).toHaveAccessibleName("0 of 6 digits");
    await expect.poll(async () => (await kept(locked)).fails).toBe(i + 1);
  }
  await locked.keyboard.type("000000");
  await expect(said(locked)).toHaveText("Too many tries. Again in 30 seconds.");
  await expect(locked.locator(".keys")).toHaveAttribute("data-resting", "true");
  // The right passcode is not taken while the device waits.
  await locked.keyboard.type(PASSCODE);
  await expect(pad(locked)).toHaveAccessibleName("0 of 6 digits");
  await locked.close();

  const again = await context.newPage();
  await again.goto("/");
  await expect(said(again)).toHaveText(/^Too many tries\. Again in \d+ seconds\.$/);
  await expect(again.locator(".keys")).toHaveAttribute("data-resting", "true");
  // When the wait is over the passcode opens it, and the count starts again.
  await again.evaluate(() => {
    const lock = JSON.parse(localStorage.getItem("fd-lock")!);
    localStorage.setItem("fd-lock", JSON.stringify({ ...lock, until: 0 }));
  });
  const after = await context.newPage();
  await after.goto("/");
  await awake(after);
  await after.keyboard.type(PASSCODE);
  await expect(home(after)).toBeVisible();
  expect(await kept(after)).toMatchObject({ fails: 0, until: 0 });
});

test("a passcode changed elsewhere is learned from the server at the next unlock", async ({
  page,
  context,
}) => {
  await signIn(page);
  const other = "271828";
  const session = await (await page.request.get("/api/v1/auth/session")).json();
  const change = (current: string, passcode: string) =>
    post(
      page.request,
      "/auth/passcode/change",
      { current, passcode, confirm: passcode },
      session.access_token,
    );
  expect((await change(PASSCODE, other)).status()).toBe(200);
  try {
    // Open and online, the device hears that its copy is of an older passcode.
    const open = await context.newPage();
    await open.goto("/");
    await expect(home(open)).toBeVisible();
    await expect.poll(async () => (await kept(open)).stale).toBe(true);
    await open.close();

    await asksAfter(page, 0);
    const locked = await context.newPage();
    await locked.goto("/");
    await expect(pad(locked)).toBeVisible();
    await locked.keyboard.type(PASSCODE);
    await expect(said(locked)).toHaveText("Not that one.");
    await locked.keyboard.type(other);
    await expect(home(locked)).toBeVisible();
    expect(await kept(locked)).toMatchObject({ stale: false, fails: 0 });
  } finally {
    clearLockout();
    expect((await change(other, PASSCODE)).status()).toBe(200);
  }
});
