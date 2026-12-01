// What must survive a restart, and what a restart with RESET_PASSCODE does (spec 05). A second
// server is started on the journal's own `/data`, as the container would be started again.
import { spawn, type ChildProcess } from "node:child_process";
import { request as playwrightRequest, type APIRequestContext } from "@playwright/test";
import { JOURNAL_URL } from "../playwright.config.ts";
import { fromRoot } from "../support/paths.ts";
import { clearLockout, DATA_DIR, ensureSetup, PASSCODE, post, signIn } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

const PORT = Number(new URL(JOURNAL_URL).port) + 2;
const RESTARTED_URL = `http://127.0.0.1:${PORT}`;

let server: ChildProcess | undefined;
let restarted: APIRequestContext;

async function start(env: Record<string, string>): Promise<void> {
  server = spawn(
    process.execPath,
    [fromRoot("tests/e2e/support/serve-standalone.mjs"), String(PORT)],
    {
      env: { ...process.env, FEED_DATA_DIR: DATA_DIR, ...env },
      stdio: "ignore",
    },
  );
  await expect
    .poll(async () => (await restarted.get("/api/v1/health").catch(() => null))?.status() ?? 0, {
      timeout: 60_000,
    })
    .toBe(200);
}

async function stop(): Promise<void> {
  if (!server) return;
  const gone = new Promise((resolve) => server!.once("exit", resolve));
  server.kill("SIGTERM");
  await gone;
  server = undefined;
}

test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  restarted = await playwrightRequest.newContext({ baseURL: RESTARTED_URL });
});
test.afterEach(async () => {
  await stop();
  clearLockout();
});
test.afterAll(() => restarted.dispose());

const attempt = (request: APIRequestContext, passcode: string) =>
  post(request, "/auth/passcode", {
    passcode,
    device: { name: "A restarted server", kind: "web" },
  });

test("a lockout is still in force after the server restarts", async ({ request }) => {
  clearLockout();
  for (let i = 0; i < 5; i++) await attempt(request, "000000");
  expect((await attempt(request, PASSCODE)).status()).toBe(423);
  await start({});
  const still = await attempt(restarted, PASSCODE);
  expect(still.status()).toBe(423);
  expect((await still.json()).error.code).toBe("locked");
});

test("RESET_PASSCODE clears the passcode at start; choosing a new one signs every device out", async ({
  page,
  request,
}) => {
  const before = await signIn(page);
  await start({ RESET_PASSCODE: "true" });

  // The passcode is gone and nothing else is: the instance asks for a new one.
  const state = await (await restarted.get("/api/v1/setup/state")).json();
  expect(state).toMatchObject({ stage: "passcode", passcode: null });
  expect((await attempt(restarted, PASSCODE)).status()).toBe(503);
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole("heading", { name: "Choose a passcode" })).toBeVisible();

  await page.getByLabel("Passcode").fill(PASSCODE);
  await page.getByLabel("Once more").fill(PASSCODE);
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page).toHaveURL(/\/signin$/);

  // The session from before the reset is over, on the token and on the cookie.
  expect(
    (
      await request.get("/api/v1/devices", {
        headers: { Authorization: `Bearer ${before.access_token}` },
      })
    ).status(),
  ).toBe(401);
  expect((await page.request.get("/api/v1/auth/session")).status()).toBe(401);
  // The new passcode opens it, with one device: this one.
  const after = await signIn(page);
  const devices = await (
    await page.request.get("/api/v1/devices", {
      headers: { Authorization: `Bearer ${after.access_token}` },
    })
  ).json();
  expect(devices.devices).toHaveLength(1);
});
