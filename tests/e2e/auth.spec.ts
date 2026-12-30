// Signing in and out, the lockout, sessions, devices and API tokens (spec 05), and the
// plumbing of `/api/v1` (spec 15): the envelope, the limits, the headers.
import { existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import {
  post,
  clearLockout,
  DATA_DIR,
  ensureSetup,
  PASSCODE,
  signIn,
  stack,
} from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
});
test.beforeEach(() => clearLockout());
test.afterAll(() => clearLockout());

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
/** Signs out as the app does: from the page, so that the browser itself drops the cookie. */
const signOut = (page: Page) =>
  page.evaluate(async () => (await fetch("/api/v1/auth/signout", { method: "POST" })).json());
/** The keys rest until the screen knows what kind of passcode it is asking for. */
const awake = (page: Page) => expect(page.locator(".keys")).not.toHaveAttribute("data-resting");
const type = async (page: Page, digits: string) => {
  for (const digit of digits) await page.getByRole("button", { name: digit, exact: true }).click();
};

test("the page is not seen before it opens out of the squares", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, "on a computer it is beside the paper");
  // Of every frame: whether the blank page is there, and whether it is on its way.
  await page.addInitScript(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    const look = () => {
      const view = document.querySelector('.stage > [data-view="write"]');
      const now = document.querySelector(".air .folding")
        ? "opens"
        : view?.checkVisibility({ visibilityProperty: true })
          ? "there"
          : "nothing";
      if (seen.at(-1) !== now) seen.push(now);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto("/signin");
  await awake(page);
  await type(page, PASSCODE);
  await expect(page.getByRole("textbox", { name: "Your thought" })).toBeFocused();
  const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  await expect.poll(async () => (await seen()).at(-1)).toBe("there");
  expect((await seen()).filter((each) => each !== "nothing")).toEqual(["opens", "there"]);
});

test("the passcode opens Feed, and the page never holds the refresh token", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/signin$/);
  const dots = page.locator(".slots");
  await expect(dots).toHaveAccessibleName("0 of 6 digits");
  await awake(page);

  await type(page, "000000");
  await expect(page.locator("[role=alert]:not(#__next-route-announcer__)")).toHaveText(
    "Not that one.",
  );
  await expect(dots).toHaveAccessibleName("0 of 6 digits");

  await type(page, PASSCODE.slice(0, 3));
  await expect(dots).toHaveAccessibleName("3 of 6 digits");
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(dots).toHaveAccessibleName("2 of 6 digits");
  await type(page, PASSCODE.slice(2));
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  await expect(page.getByRole("textbox", { name: "Your thought" })).toBeFocused();

  const cookie = (await context.cookies()).find((c) => c.name === "fd-auth");
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
  expect(await page.evaluate(() => document.cookie)).not.toContain("fd-auth");
  // Signed in, the sign-in screen has nothing to ask.
  const other = await context.newPage();
  await other.goto("/signin");
  await expect(other).toHaveURL(/127\.0\.0\.1:\d+\/$/);
});

test("a page asked for before signing in is where signing in leads", async ({ page, context }) => {
  await page.goto("/paper/2024-05-06");
  await expect(page).toHaveURL(/\/signin\?next=%2Fpaper%2F2024-05-06$/);
  await awake(page);
  await page.keyboard.type(PASSCODE);
  await expect(page).toHaveURL(/\/paper\/2024-05-06$/);
  // Nowhere but this app: an address on another site is not followed.
  expect(await signOut(page)).toEqual({ ok: true });
  const again = await context.newPage();
  await again.goto("/signin?next=//elsewhere.example.com/");
  await awake(again);
  await again.keyboard.type(PASSCODE);
  await expect(again).toHaveURL(/127\.0\.0\.1:\d+\/$/);
});

test("five wrong passcodes lock sign-in for everyone, and the lock is kept on disk", async ({
  page,
  request,
}) => {
  const attempt = (passcode: string) =>
    post(request, "/auth/passcode", { passcode, device: { name: "A guesser", kind: "web" } });
  for (let i = 0; i < 4; i++) {
    const wrong = await attempt("000000");
    expect(wrong.status()).toBe(401);
    expect(await wrong.json()).toEqual({
      error: { code: "unauthorized", message: "That passcode didn't work. Try again." },
    });
  }
  const fifth = await attempt("000000");
  expect(fifth.status()).toBe(423);
  expect(fifth.headers()["retry-after"]).toBe("30");
  expect(await fifth.json()).toMatchObject({ error: { code: "locked", retry_after_seconds: 30 } });
  // Locked, the right passcode is refused too, and is not counted.
  expect((await attempt(PASSCODE)).status()).toBe(423);
  const kept = JSON.parse(readFileSync(`${DATA_DIR}/lockout.json`, "utf8"));
  expect(kept.failures).toBe(5);
  expect(kept.lockedUntil).toBeGreaterThan(Date.now());

  // The screen says how long, and counts down.
  await page.goto("/signin");
  await awake(page);
  await page.keyboard.type(PASSCODE);
  await expect(page.locator("[role=alert]:not(#__next-route-announcer__)")).toHaveText(
    /^Too many tries\. Again in \d+ seconds\.$/,
  );
  await expect(page.locator(".keys")).toHaveAttribute("data-resting", "true");

  // When the wait is over the passcode works, and the count starts again.
  clearLockout();
  expect((await attempt(PASSCODE)).status()).toBe(200);
  expect(
    existsSync(`${DATA_DIR}/lockout.json`) &&
      JSON.parse(readFileSync(`${DATA_DIR}/lockout.json`, "utf8")).failures,
  ).toBe(0);
});

test("the session endpoint hands the page a short-lived token, and only to a signed-in browser", async ({
  page,
  playwright,
  baseURL,
}) => {
  const stranger = await playwright.request.newContext({ baseURL });
  const refused = await stranger.get("/api/v1/auth/session");
  expect(refused.status()).toBe(401);
  expect((await refused.json()).error.code).toBe("unauthorized");
  await stranger.dispose();

  const signedIn = await signIn(page);
  const session = await (await page.request.get("/api/v1/auth/session")).json();
  expect(session).toMatchObject({ user_id: signedIn.user_id, device_id: signedIn.device_id });
  expect(session.expires_at * 1000).toBeGreaterThan(Date.now() + 5 * 60_000);
  expect(session.expires_at * 1000).toBeLessThanOrEqual(Date.now() + 61 * 60_000);
  // The token is the owner's own: the database answers it, and only about the owner's rows.
  const direct = await page.request.get(`${stack().url}/rest/v1/fd_devices?select=id`, {
    headers: { apikey: stack().anonKey, ...bearer(session.access_token) },
  });
  expect((await direct.json()).map((row: { id: string }) => row.id)).toContain(signedIn.device_id);
});

test("signing out ends the session at once, and leads back to the passcode", async ({
  page,
  context,
}) => {
  const session = await signIn(page);
  const devices = () =>
    page.request.get("/api/v1/devices", { headers: bearer(session.access_token) });
  expect((await devices()).status()).toBe(200);
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Your thought" })).toBeFocused();

  expect(await signOut(page)).toEqual({ ok: true });
  expect((await context.cookies()).some((cookie) => cookie.name === "fd-auth")).toBe(false);
  expect((await page.request.get("/api/v1/auth/session")).status()).toBe(401);
  // The token the page held is refused before it runs out.
  expect((await devices()).status()).toBe(401);
  const after = await context.newPage();
  await after.goto("/");
  await expect(after).toHaveURL(/\/signin$/);
});

test("devices are listed, and any one of them can be signed out", async ({ page, browser }) => {
  const here = await signIn(page, "The desk");
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  const there = await signIn(other, "The phone");

  const list = async () =>
    (
      await (
        await page.request.get("/api/v1/devices", { headers: bearer(here.access_token) })
      ).json()
    ).devices;
  const devices = await list();
  expect(devices.find((d: { id: string }) => d.id === here.device_id)).toMatchObject({
    name: "The desk",
    kind: "web",
    current: true,
  });
  expect(devices.find((d: { id: string }) => d.id === there.device_id)).toMatchObject({
    name: "The phone",
    current: false,
  });

  const revoked = await page.request.delete(`/api/v1/devices/${there.device_id}`, {
    headers: bearer(here.access_token),
  });
  expect(await revoked.json()).toEqual({ ok: true });
  expect((await list()).map((d: { id: string }) => d.id)).not.toContain(there.device_id);
  // The phone is out: its token, and its cookie.
  expect(
    (await other.request.get("/api/v1/devices", { headers: bearer(there.access_token) })).status(),
  ).toBe(401);
  expect((await other.request.get("/api/v1/auth/session")).status()).toBe(401);
  // The desk is not.
  expect((await page.request.get("/api/v1/auth/session")).status()).toBe(200);
  const gone = await page.request.delete(`/api/v1/devices/${there.device_id}`, {
    headers: bearer(here.access_token),
  });
  expect(gone.status()).toBe(404);
  await otherContext.close();
});

test("an API token is shown once, writes a thought exactly once, and stops when revoked", async ({
  page,
  playwright,
  baseURL,
}) => {
  const session = await signIn(page);
  const made = await page.request.post("/api/v1/tokens", {
    data: { name: "The Shortcut" },
    headers: bearer(session.access_token),
  });
  expect(made.status()).toBe(201);
  const { token, id, hint } = await made.json();
  expect(token).toMatch(/^fd_[\w-]{43}$/);
  expect(hint).toBe(token.slice(0, 7));
  const listed = await (
    await page.request.get("/api/v1/tokens", { headers: bearer(session.access_token) })
  ).json();
  expect(listed.tokens.find((t: { id: string }) => t.id === id)).toMatchObject({
    name: "The Shortcut",
    hint,
    last_used_at: null,
  });
  expect(JSON.stringify(listed)).not.toContain(token);

  // Another program, with nothing but the token.
  const program = await playwright.request.newContext({ baseURL, extraHTTPHeaders: bearer(token) });
  const thought = {
    id: randomUUID(),
    body: "Sent from the lock screen. #shortcut",
    written_at: "2026-05-03T14:50:00Z",
    tz: "Asia/Tokyo",
    lat: 35.0445678,
    lng: 135.7912345,
    source: "shortcut",
  };
  const written = await program.post("/api/v1/thoughts", { data: thought });
  expect(written.status()).toBe(201);
  expect(await written.json()).toMatchObject({
    id: thought.id,
    body: thought.body,
    local_date: "2026-05-03",
    tags: ["shortcut"],
    lat: 35.04457,
    lng: 135.79123,
    source: "shortcut",
    revision: 1,
  });
  // Sent again, and again with other words: nothing changes.
  const again = await program.post("/api/v1/thoughts", {
    data: { ...thought, body: "Sent twice." },
  });
  expect(again.status()).toBe(200);
  expect((await again.json()).body).toBe(thought.body);
  expect((await (await program.get(`/api/v1/thoughts/${thought.id}`)).json()).revision).toBe(1);
  // Without an id the server makes one, and the moment is now.
  const bare = await (
    await program.post("/api/v1/thoughts", { data: { body: "No id.", tz: "Europe/London" } })
  ).json();
  expect(bare.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(Math.abs(Date.parse(bare.written_at) - Date.now())).toBeLessThan(60_000);
  expect(
    (
      await (
        await page.request.get("/api/v1/tokens", { headers: bearer(session.access_token) })
      ).json()
    ).tokens.find((t: { id: string }) => t.id === id).last_used_at,
  ).not.toBeNull();

  // What the database refuses comes back in the envelope, as the caller's mistake.
  for (const [data, message] of [
    [{ body: "Nowhere.", tz: "Mars/Olympus" }, /Unknown time zone/],
    [{ body: "   ", tz: "UTC" }, /needs some text/],
    [{ body: "Half a place.", tz: "UTC", lat: 1 }, /both lat and lng/],
    [{ tz: "UTC" }, /^“body” is missing\.$/],
  ] as const) {
    const refused = await program.post("/api/v1/thoughts", { data });
    expect(refused.status(), JSON.stringify(data)).toBe(400);
    const { error } = await refused.json();
    expect(error.code).toBe("bad_request");
    expect(error.message).toMatch(message);
  }
  expect((await program.get(`/api/v1/thoughts/${randomUUID()}`)).status()).toBe(404);
  expect((await program.get("/api/v1/thoughts/not-an-id")).status()).toBe(400);
  // A token does not make tokens.
  expect((await program.post("/api/v1/tokens", { data: { name: "Another" } })).status()).toBe(403);

  const revoked = await page.request.delete(`/api/v1/tokens/${id}`, {
    headers: bearer(session.access_token),
  });
  expect(await revoked.json()).toEqual({ ok: true });
  const after = await program.get(`/api/v1/thoughts/${thought.id}`);
  expect(after.status()).toBe(401);
  expect((await after.json()).error.message).toBe("That API token is not known, or was revoked.");
  await program.dispose();
});

test("signing out everywhere ends every session; API tokens go on working", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const here = await signIn(page, "The desk");
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  const there = await signIn(other, "The phone");
  const { token, id } = await (
    await page.request.post("/api/v1/tokens", {
      data: { name: "Kept" },
      headers: bearer(here.access_token),
    })
  ).json();
  const program = await playwright.request.newContext({ baseURL, extraHTTPHeaders: bearer(token) });
  const first = await (
    await program.post("/api/v1/thoughts", { data: { body: "Before.", tz: "UTC" } })
  ).json();

  expect(
    await (
      await page.request.post("/api/v1/auth/signout-everywhere", {
        headers: bearer(here.access_token),
      })
    ).json(),
  ).toEqual({ ok: true });
  for (const [who, session] of [
    [page, here],
    [other, there],
  ] as const) {
    expect((await who.request.get("/api/v1/auth/session")).status()).toBe(401);
    expect(
      (
        await who.request.get("/api/v1/devices", { headers: bearer(session.access_token) })
      ).status(),
    ).toBe(401);
  }
  expect((await (await program.get(`/api/v1/thoughts/${first.id}`)).json()).body).toBe("Before.");
  // And the passcode still opens it.
  const back = await signIn(page, "The desk");
  expect(
    (
      await (
        await page.request.get("/api/v1/devices", { headers: bearer(back.access_token) })
      ).json()
    ).devices,
  ).toHaveLength(1);
  await page.request.delete(`/api/v1/tokens/${id}`, { headers: bearer(back.access_token) });
  await program.dispose();
  await otherContext.close();
});

test("the passcode can be changed to six to twelve digits, and the sign-in asks for as many", async ({
  page,
  browser,
}) => {
  const session = await signIn(page);
  const change = (data: Record<string, string>) =>
    post(page.request, "/auth/passcode/change", data, session.access_token);
  const next = "271828182845";
  expect((await change({ current: "000000", passcode: next, confirm: next })).status()).toBe(401);
  for (const not of ["12345", "1234567890123", "paper boats"])
    expect((await change({ current: PASSCODE, passcode: not, confirm: not })).status()).toBe(400);
  expect((await change({ current: PASSCODE, passcode: next, confirm: "271828" })).status()).toBe(
    400,
  );
  expect((await change({ current: PASSCODE, passcode: next, confirm: next })).status()).toBe(200);
  try {
    const context = await browser.newContext();
    const fresh = await context.newPage();
    await fresh.goto("/signin");
    await expect(fresh.locator(".slots")).toHaveAccessibleName("0 of 12 digits");
    // The last digit sends it: there is no key for that.
    await expect(fresh.getByRole("button")).toHaveText([..."1234567890", "Delete"]);
    await fresh.keyboard.type(next);
    await expect(fresh).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await context.close();
  } finally {
    clearLockout();
    expect((await change({ current: next, passcode: PASSCODE, confirm: PASSCODE })).status()).toBe(
      200,
    );
  }
});

test("too many wrong ones have to wait, and it counts down", async ({ page }) => {
  await page.goto("/signin");
  await expect(page.locator(".slots")).toHaveAccessibleName("0 of 6 digits");
  // The page has no words of its own.
  await expect(page.locator(".lock-sheet")).not.toContainText(/Feed|passcode|welcome/i);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.type("000000");
    await expect(page.locator(".lock-said")).toHaveText("Not that one.");
    await expect(page.locator(".slots")).toHaveAccessibleName("0 of 6 digits");
  }
  await page.keyboard.type("000000");
  const said = page.locator(".lock-said");
  await expect(said).toHaveText(/^Too many tries\. Again in (30|29|28) seconds\.$/);
  await expect(said).toHaveText(/ (27|26|25) seconds/);
  await page.keyboard.type("0");
  await expect(page.locator(".slots")).toHaveAccessibleName("0 of 6 digits");
});

test("every failure is the same envelope, and a caller over the limit is told how long to wait", async ({
  request,
}) => {
  const garbled = await request.post("/api/v1/auth/passcode", {
    data: Buffer.from("{not json"),
    headers: { "Content-Type": "application/json" },
  });
  expect(garbled.status()).toBe(400);
  expect(await garbled.json()).toEqual({
    error: { code: "bad_request", message: "The request body is not valid JSON." },
  });
  const empty = await request.post("/api/v1/auth/passcode", { data: {} });
  expect((await empty.json()).error).toMatchObject({
    code: "bad_request",
    message: "“passcode” is missing.",
  });
  const nobody = await request.get("/api/v1/devices");
  expect(nobody.status()).toBe(401);
  expect(nobody.headers()["cache-control"]).toBe("no-store");

  // A cookie's request from another site is refused.
  const foreign = await request.post("/api/v1/auth/signout", {
    headers: { Origin: "https://elsewhere.example.com" },
  });
  expect(foreign.status()).toBe(403);
  expect((await foreign.json()).error.code).toBe("forbidden");

  // Thirty tokens that are not tokens in a minute; the next is not even looked at.
  let limited;
  for (let i = 0; i < 40 && !limited; i++) {
    // From an address of its own, so that the other tests are not counted with it.
    const response = await request.get("/api/v1/devices", {
      headers: { ...bearer(`fd_${"x".repeat(43)}`), "X-Forwarded-For": "203.0.113.9" },
    });
    if (response.status() === 429) limited = response;
    else expect(response.status()).toBe(401);
  }
  expect(limited, "the limit was reached").toBeDefined();
  expect(Number(limited!.headers()["retry-after"])).toBeGreaterThan(0);
  expect(await limited!.json()).toMatchObject({
    error: { code: "rate_limited", retry_after_seconds: expect.any(Number) },
  });
});

test("the policy and the other headers are on every answer", async ({ page, request }) => {
  const supabase = new URL(stack().url).origin;
  for (const path of ["/signin", "/demo", "/api/v1/health", "/api/v1/setup/state"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    const headers = response.headers();
    const policy = headers["content-security-policy"] ?? "";
    expect(policy, path).toContain("default-src 'self'");
    expect(policy, path).toContain(
      `connect-src 'self' ${supabase} ${supabase.replace("http", "ws")}`,
    );
    expect(policy, path).toContain("frame-ancestors 'none'");
    // No origin but this one and the owner's Supabase is named anywhere in it.
    expect(
      policy
        .match(/https?:\/\/[^\s;]+|wss?:\/\/[^\s;]+/g)
        ?.every((origin) => origin.includes(new URL(supabase).host)),
      policy,
    ).toBe(true);
  }
  for (const path of [
    "/signin",
    "/api/v1/health",
    "/demo/fonts/gloock-400-normal.woff2",
    "/demo/icons/edition-192.png",
    "/demo/sw.js",
  ]) {
    const headers = (await request.get(path)).headers();
    expect(headers["referrer-policy"], path).toBe("no-referrer");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["permissions-policy"], path).toMatch(/^geolocation=\(self\), camera=\(\)/);
  }
  // And a page lives within it: nothing it does is refused by the policy.
  await page.goto("/demo");
  await expect(page.locator(".wheel")).toHaveText(/\d/);
});

test("the API describes itself, route for route", async ({ request }) => {
  const document = await (await request.get("/api/v1/openapi.json")).json();
  expect(document.openapi).toBe("3.1.0");
  expect(
    document.paths["/thoughts"].post.requestBody.content["application/json"].schema.properties.tz
      .type,
  ).toBe("string");
  expect(document.paths["/devices/{id}"].delete.security).toEqual([{ bearer: [] }]);
});
