// Passkeys (spec 05): made, used and taken away, with an authenticator that Chromium invents. The
// address is a name here, since a browser gives no passkey to a number.
import type { CDPSession, Page } from "@playwright/test";
import { JOURNAL_URL } from "../playwright.config.ts";
import {
  asked,
  empty,
  emptyJournal,
  field,
  inStep,
  OWNER,
  settingsPage,
  still,
  toSettings,
} from "../support/app.ts";
import { clearLockout, ensureSetup, PASSCODE, post } from "../support/journal.ts";
import type pg from "pg";
import { expect, test } from "./support/fixtures.ts";

const HERE = JOURNAL_URL.replace("127.0.0.1", "localhost");
test.use({ baseURL: HERE });
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "only Chromium invents an authenticator",
);

let db: pg.Client;
test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: JOURNAL_URL });
  await ensureSetup(request);
  await request.dispose();
  db = await emptyJournal(playwright, JOURNAL_URL);
});
test.beforeEach(async () => {
  clearLockout();
  await empty(db);
});
test.afterEach(async ({ page }) => {
  // None is left for the next test.
  const session = await page.request.get("/api/v1/auth/session");
  if (!session.ok()) return;
  const headers = { Authorization: `Bearer ${(await session.json()).access_token}` };
  const { passkeys } = await (await page.request.get("/api/v1/auth/passkeys", { headers })).json();
  for (const { id } of passkeys)
    await page.request.delete(`/api/v1/auth/passkeys/${id}`, { headers });
});
// (Where all of it is skipped there is none.)
test.afterAll(() => (db as pg.Client | undefined)?.end());

async function authenticator(page: Page): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId: id } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, id };
}
async function signIn(page: Page): Promise<void> {
  await page.goto("/signin");
  await expect(page.locator(".keys")).not.toHaveAttribute("data-resting");
  await page.keyboard.type(PASSCODE);
  await inStep(page);
  await still(page);
}
const use = (page: Page) => page.getByRole("button", { name: "Use a passkey" });
async function add(page: Page): Promise<void> {
  await toSettings(page, "Passcode");
  await settingsPage(page).getByRole("button", { name: "Add a passkey" }).click();
  await expect(settingsPage(page).getByRole("list", { name: "Passkeys" })).toContainText(
    /Added today, not used yet/,
  );
}

test("one is added in Settings, signs in beside the passcode, and is taken away", async ({
  page,
}) => {
  await authenticator(page);
  await page.goto("/signin");
  await expect(page.locator(".keys")).not.toHaveAttribute("data-resting");
  await expect(use(page)).toHaveCount(0);
  await signIn(page);
  await add(page);
  await page.context().clearCookies();
  await page.goto("/signin");
  await expect(use(page)).toBeVisible();
  // While the passcodes have to wait, a passkey goes on working.
  for (let i = 0; i < 5; i++)
    await post(page.request, "/auth/passcode", {
      passcode: "000000",
      device: { name: "Somebody", kind: "web" },
    });
  await use(page).click();
  await inStep(page);
  await expect(field(page)).toBeVisible();
  await toSettings(page, "Passcode");
  const list = settingsPage(page).getByRole("list", { name: "Passkeys" });
  await expect(list).toContainText("used today");
  await expect(list).not.toContainText(", for");
  // One that was made at another address of this Feed says so.
  await page.route("**/api/v1/auth/passkeys", async (route) => {
    const answer = await route.fetch();
    const { passkeys } = (await answer.json()) as { passkeys: object[] };
    const made = passkeys.map((each) => ({ ...each, host: "feed.example.com" }));
    await route.fulfill({ response: answer, json: { passkeys: made } });
  });
  await page.reload();
  await expect(list).toContainText("used today, for feed.example.com");
  await page.unroute("**/api/v1/auth/passkeys");
  await list.getByRole("button", { name: /^Remove: / }).click();
  await asked(page).getByRole("button", { name: "Remove it" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(0);
  await page.context().clearCookies();
  await page.goto("/signin");
  await expect(page.locator(".keys")).not.toHaveAttribute("data-resting");
  await expect(use(page)).toHaveCount(0);
});

test("it opens the lock with no signal, and a stranger’s does not", async ({ page, context }) => {
  const { cdp, id } = await authenticator(page);
  await signIn(page);
  await add(page);
  await expect
    .poll(() =>
      page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
    )
    .toBe("activated");
  // The lock asks at once: the setting is the journal's, and the device hears of it.
  await db.query(`insert into fd_settings (user_id, lock_after_s) values (${OWNER}, 0)
                  on conflict (user_id) do update set lock_after_s = 0`);
  await expect
    .poll(
      () =>
        page.evaluate(() => JSON.parse(localStorage.getItem("fd-lock") as string).after as number),
      { timeout: 40_000 },
    )
    .toBe(0);
  await context.setOffline(true);
  await page.goto("/");
  await expect(use(page)).toBeVisible();
  // Whoever is there is not the one whose passkey it is: the page stays as it is, and says nothing.
  await cdp.send("WebAuthn.setUserVerified", { authenticatorId: id, isUserVerified: false });
  await use(page).click();
  await expect(use(page)).toBeEnabled();
  await expect(page.locator(".lock-sheet")).toBeVisible();
  await cdp.send("WebAuthn.setUserVerified", { authenticatorId: id, isUserVerified: true });
  await use(page).click();
  await expect(field(page)).toBeVisible();
  await context.setOffline(false);
});

test("the API takes no passkey it did not ask for, and lets no token near them", async ({
  page,
}) => {
  await signIn(page);
  const session = await (await page.request.get("/api/v1/auth/session")).json();
  const owner = { Authorization: `Bearer ${session.access_token}` };
  const made = await (
    await page.request.post("/api/v1/tokens", { headers: owner, data: { name: "QA" } })
  ).json();
  const token = { Authorization: `Bearer ${made.token}` };
  const options = await page.request.post("/api/v1/auth/passkeys/options", { headers: owner });
  expect(await options.json()).toMatchObject({
    rp: { id: "localhost", name: "Feed" },
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  for (const [method, path] of [
    ["get", "/auth/passkeys"],
    ["post", "/auth/passkeys/options"],
    ["post", "/auth/passkeys"],
    ["delete", "/auth/passkeys/any"],
    ["post", "/auth/passcode/change"],
    ["post", "/auth/signout"],
    ["post", "/auth/signout-everywhere"],
    ["post", "/tokens"],
    ["delete", `/tokens/${made.id}`],
    ["delete", `/devices/${made.id}`],
  ] as const) {
    const answer = await page.request[method](`/api/v1${path}`, { headers: token, data: {} });
    expect(answer.status(), path).toBe(403);
    // (What a token does with the passcode beside it is in proof.spec.ts.)
    const browsers = method !== "delete" && path.startsWith("/auth/passkeys");
    expect((await answer.json()).error.code, path).toBe(browsers ? "forbidden" : "needs_proof");
  }
  const invented = await page.request.post("/api/v1/auth/passkey", {
    headers: { origin: HERE },
    data: {
      response: { id: "bm9uZQ", rawId: "bm9uZQ", type: "public-key", response: {} },
      device: { name: "Somebody", kind: "web" },
    },
  });
  expect(invented.status()).toBe(401);
  await page.request.delete(`/api/v1/tokens/${made.id}`, { headers: owner });
});
