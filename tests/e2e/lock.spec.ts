// The lock of the app (spec 05): on the device, by the device, with or without a network.
import type { BrowserContext, Page } from "@playwright/test";
import { JOURNAL_URL } from "../playwright.config.ts";
import { clearLockout, ensureSetup, PASSCODE, post } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
});
test.beforeEach(() => clearLockout());

const key = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const home = (page: Page) => page.getByLabel("what’s on your mind");
const pad = (page: Page) => page.locator(".cover .lock-dots");

/** Signs in on the sign-in screen, as the owner does: the device then has its own verifier. */
async function signIn(page: Page, { passkeyOffer = false } = {}): Promise<void> {
  await page.goto("/signin");
  await expect(key(page, "1")).toBeEnabled();
  await page.keyboard.type(PASSCODE);
  await expect(home(page)).toBeVisible();
  // The composer is in the page as the server sent it; the app is running once it has
  // read its own store, which it says here.
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  // The offer of a passkey depends on the machine the browser runs on: answered, but for
  // the test that is about it.
  if (!passkeyOffer) await patch(page, { asked: true });
}

const patch = (page: Page, change: Record<string, unknown>) =>
  page.evaluate((over) => {
    localStorage.setItem(
      "fd-lock",
      JSON.stringify({ ...JSON.parse(localStorage.getItem("fd-lock")!), ...over }),
    );
  }, change);
const kept = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("fd-lock") ?? "null"));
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
  await expect(pad(later)).toHaveAccessibleName("no of six digits entered");
  // What the journal's page draws is not hidden: it is not there.
  await expect(later.locator(".behind-lock")).toHaveCount(0);
  await expect(later.locator("main")).toHaveCount(0);
  expect(await later.evaluate(() => document.body.innerText)).not.toContain("what’s on your mind");

  await later.keyboard.type(PASSCODE);
  await expect(home(later)).toBeVisible();
  await expect(later.locator(".cover")).toBeHidden();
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
  await expect(page.locator(".behind-lock")).toHaveCount(0);

  await page.keyboard.type("000000");
  await expect(page.locator(".cover [role=alert]")).toHaveText(
    "That passcode didn't work. Try again.",
  );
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
  await expect(page.locator(".behind-lock")).toBeHidden();
  await visibility(page, "visible");
  await expect(page.locator(".cover")).toBeHidden();
  await expect(home(page)).toBeVisible();

  await visibility(page, "hidden");
  await lastSeen(page, 6);
  await visibility(page, "visible");
  await expect(pad(page)).toBeVisible();
  await expect(page.locator(".behind-lock")).toHaveCount(0);
  for (const digit of PASSCODE) await key(page, digit).click();
  await expect(home(page)).toBeVisible();
});

test("the timeout is the owner's: at once, or never", async ({ page, context }) => {
  await signIn(page);
  await patch(page, { after: 0 });
  const atOnce = await context.newPage();
  await atOnce.goto("/");
  await expect(pad(atOnce)).toBeVisible();
  await atOnce.close();

  await patch(page, { after: null });
  const never = await openAfter(context, 60 * 24 * 30);
  await expect(home(never)).toBeVisible();
});

test("five wrong passcodes make the device wait, and it goes on waiting when opened again", async ({
  page,
  context,
}) => {
  await signIn(page);
  await patch(page, { after: 0 });
  const locked = await context.newPage();
  await locked.goto("/");
  await expect(pad(locked)).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await locked.keyboard.type("000000");
    await expect(locked.locator(".cover [role=alert]")).toHaveText(
      "That passcode didn't work. Try again.",
    );
    await expect(pad(locked)).toHaveAccessibleName("no of six digits entered");
    await expect.poll(async () => (await kept(locked)).fails).toBe(i + 1);
  }
  await locked.keyboard.type("000000");
  await expect(locked.locator(".cover [role=alert]")).toHaveText(
    "Too many attempts. Try again in 30 seconds.",
  );
  await expect(key(locked, "1")).toBeDisabled();
  // The right passcode is not taken while the device waits.
  await locked.keyboard.type(PASSCODE);
  await expect(pad(locked)).toHaveAccessibleName("no of six digits entered");
  await locked.close();

  const again = await context.newPage();
  await again.goto("/");
  await expect(again.locator(".cover [role=alert]")).toHaveText(
    /^Too many attempts\. Try again in \d+ seconds\.$/,
  );
  await expect(key(again, "1")).toBeDisabled();
  // When the wait is over the passcode opens it, and the count starts again.
  await patch(again, { until: 0 });
  const after = await context.newPage();
  await after.goto("/");
  await expect(key(after, "1")).toBeEnabled();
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

    await patch(page, { after: 0 });
    const locked = await context.newPage();
    await locked.goto("/");
    await expect(pad(locked)).toBeVisible();
    await locked.keyboard.type(PASSCODE);
    await expect(locked.locator(".cover [role=alert]")).toHaveText(
      "That passcode didn't work. Try again.",
    );
    await locked.keyboard.type(other);
    await expect(home(locked)).toBeVisible();
    expect(await kept(locked)).toMatchObject({ stale: false, fails: 0 });
  } finally {
    clearLockout();
    expect((await change(other, PASSCODE)).status()).toBe(200);
  }
});

test.describe("with a passkey", () => {
  // WebAuthn wants a site with a name: an IP address is refused.
  test.use({ baseURL: JOURNAL_URL.replace("127.0.0.1", "localhost") });

  test("a passkey, once offered and taken, opens the lock", async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(
      browserName !== "chromium",
      "reason: only Chromium can be given a pretend authenticator (CDP WebAuthn)",
    );
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    await signIn(page, { passkeyOffer: true });
    expect((await kept(page)).passkey).toBeNull();

    // The first time the passcode opens the lock, the passkey is offered.
    await visibility(page, "hidden");
    await lastSeen(page, 6);
    await visibility(page, "visible");
    await expect(pad(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Open with Face ID or Touch ID" })).toHaveCount(
      0,
    );
    await page.keyboard.type(PASSCODE);
    await expect(page.getByText("open with Face ID or Touch ID next time?")).toBeVisible();
    await page.getByRole("button", { name: "Yes" }).click();
    await expect(home(page)).toBeVisible();
    expect(await kept(page)).toMatchObject({
      asked: true,
      passkey: expect.stringMatching(/^[A-Za-z0-9+/=]{16,}$/),
    });

    // From then on the pad has a key for it.
    await visibility(page, "hidden");
    await lastSeen(page, 6);
    await visibility(page, "visible");
    await page.getByRole("button", { name: "Open with Face ID or Touch ID" }).click();
    await expect(home(page)).toBeVisible();
    await expect(page.locator(".cover")).toBeHidden();
  });
});
