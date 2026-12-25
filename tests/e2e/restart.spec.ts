// What must survive a restart, and what a restart with RESET_PASSCODE does (spec 05). A second
// server is started on the journal's own `/data`, as the container would be started again.
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { type APIRequestContext, type Page, request as playwrightRequest } from "@playwright/test";
import { JOURNAL_URL } from "../playwright.config.ts";
import { fromRoot } from "../support/paths.ts";
import {
  clearLockout,
  DATA_DIR,
  ensureSetup,
  PASSCODE,
  post,
  signIn,
  stack,
} from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

const PORT = Number(new URL(JOURNAL_URL).port) + 2;
const RESTARTED_URL = `http://127.0.0.1:${PORT}`;

let server: ChildProcess | undefined;
let restarted: APIRequestContext;
let db: pg.Client;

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
  db = new pg.Client(stack().databaseUrl);
  await db.connect();
  restarted = await playwrightRequest.newContext({ baseURL: RESTARTED_URL });
});
test.afterEach(async () => {
  await stop();
  clearLockout();
});
test.afterAll(async () => {
  await restarted.dispose();
  await db.end();
});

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

/** The browser's own cookie, sent to the server that was started again; what comes back is not kept. */
const session = (cookie: string) =>
  restarted.get("/api/v1/auth/session", { headers: { Cookie: `fd-auth=${cookie}` } });
const keyOf = async (page: Page) =>
  (await page.context().cookies()).find((cookie) => cookie.name === "fd-auth")?.value as string;

test("a browser that heard nothing for as long as it was signed in is still signed in", async ({
  page,
}) => {
  await signIn(page);
  const key = await keyOf(page);
  // Every start forgets the access tokens, so that each asks the auth server for a new session.
  const spent = async () =>
    Number(
      (await db.query("select count(*) from auth.refresh_tokens where revoked")).rows[0].count,
    );
  const before = await spent();
  for (let i = 0; i < 4; i++) {
    await start({});
    expect((await session(key)).status(), `the ${i + 1}. time`).toBe(200);
    await stop();
  }
  expect(await spent()).toBe(before + 4);
  // What the page itself was told goes on working too.
  expect((await page.request.get("/api/v1/auth/session")).status()).toBe(200);
});

test("a cookie from before the server kept the sessions is taken, and goes on being taken", async ({
  request,
}) => {
  const signed = await post(request, "/auth/passcode", {
    passcode: PASSCODE,
    device: { name: "An older browser", kind: "client" },
  });
  const { refresh_token } = await signed.json();
  for (let i = 0; i < 3; i++) {
    await start({});
    expect((await session(refresh_token)).status()).toBe(200);
    await stop();
  }
});

test("a Supabase that cannot answer signs nobody out", async ({ page }) => {
  await signIn(page);
  const key = await keyOf(page);
  let says: [number, string] = [200, ""];
  const gateway = createServer((_, res) => {
    res.writeHead(says[0], { "Content-Type": "application/json" });
    res.end(says[1]);
  });
  await new Promise<void>((ready) => gateway.listen(0, "127.0.0.1", ready));
  try {
    await start({ SUPABASE_URL: `http://127.0.0.1:${(gateway.address() as AddressInfo).port}` });
    for (says of [
      [
        429,
        '{"code":429,"error_code":"over_request_rate_limit","msg":"Request rate limit reached"}',
      ],
      [404, '{"message":"no Route matched with those values"}'],
      [401, '{"message":"No API key found in request"}'],
      [503, "<html>"],
    ] as [number, string][]) {
      const answer = await session(key);
      expect(answer.status(), says[1]).toBe(502);
      expect(answer.headers()["set-cookie"]).toBeUndefined();
    }
    await stop();
    await start({});
    expect((await session(key)).status()).toBe(200);
  } finally {
    gateway.close();
  }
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

  await page.keyboard.type(PASSCODE);
  await expect(page.getByRole("heading", { name: "Once more" })).toBeVisible();
  await page.keyboard.type(PASSCODE);
  await expect(page.getByRole("heading", { name: "Two small things" })).toBeVisible({
    timeout: 20_000,
  });

  // The session from before the reset is over, on the token and on the cookie.
  expect(
    (
      await request.get("/api/v1/devices", {
        headers: { Authorization: `Bearer ${before.access_token}` },
      })
    ).status(),
  ).toBe(401);
  // The new passcode opened it, with one device: this one.
  const after = await (await page.request.get("/api/v1/auth/session")).json();
  const devices = await (
    await page.request.get("/api/v1/devices", {
      headers: { Authorization: `Bearer ${after.access_token}` },
    })
  ).json();
  expect(devices.devices).toHaveLength(1);
});
