// The setup wizard (spec 02, 05) on an instance nobody has set up, against the local stack.
import { existsSync, readFileSync } from "node:fs";
import pg from "pg";
import type { Locator } from "@playwright/test";
import { empty, inStep, print, sheet, still } from "../support/app.ts";
import {
  DATA_DIR,
  ensureSetup,
  PASSCODE,
  post,
  resetInstance,
  signIn,
  stack,
} from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

test.afterAll(async ({ playwright, baseURL }) => {
  // Whatever a test left, the specs after this one find an instance that is set up.
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
});

test("a new server leads to setting up, which ends with a page to write on", async ({ page }) => {
  // (With thoughts in it already, left by another test, it may open on its paper once they are fetched.)
  const db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  await empty(db);
  resetInstance();
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  const [one, two, three] = ["one", "two", "three"].map((name) => sheet(page, name)) as [
    Locator,
    Locator,
    Locator,
  ];
  await expect(one.getByRole("heading", { name: "Where do your papers live?" })).toBeVisible();
  const done = one.locator(".checks li[data-done]");

  const { url, anonKey, serviceRoleKey, databaseUrl } = stack();
  // With nothing in it, it says so in its own words, and goes to what is missing.
  await one.getByRole("button", { name: "Connect" }).click();
  await expect(one.locator(".setup-said")).toHaveText("All three are needed.");
  await expect(one.getByLabel("Supabase address")).toBeFocused();
  // A field says what is wrong with it as it is left, and is ticked when it is right.
  const address = one.locator(".field", { hasText: "Supabase address" });
  const service = one.locator(".field", { hasText: "Secret key (service role)" });
  // Something else that answers to everything is no Supabase. (This one is Feed.)
  await one.getByLabel("Supabase address").fill(new URL(page.url()).origin);
  await expect(one.locator(".setup-said")).toHaveText("");
  await one.getByLabel("Publishable key").focus();
  await expect(address.getByRole("alert")).toHaveText(
    "Something answers there, and it is not a Supabase.",
  );
  await one.getByLabel("Supabase address").fill("my server");
  await one.getByLabel("Publishable key").fill(anonKey);
  await expect(address.getByRole("alert")).toHaveText(/^That is not an address\./);
  await one.getByLabel("Supabase address").fill(url);
  await expect(address.getByRole("alert")).toHaveCount(0);
  await one.getByLabel("Secret key").fill(anonKey);
  await expect(address).toHaveAttribute("data-found", "right");
  await one.getByLabel("Publishable key").focus();
  await expect(service.getByRole("alert")).toHaveText(
    "That is the publishable key again. The secret key is the other one.",
  );
  await expect(one.getByLabel("Secret key")).toHaveAttribute("aria-invalid", "true");

  // A key of the newer kind says which it is by how it begins.
  const publishable = one.locator(".field", { hasText: "Publishable key (anon)" });
  await one.getByLabel("Publishable key").fill("sb_secret_invented");
  await one.getByLabel("Secret key").focus();
  await expect(publishable.getByRole("alert")).toHaveText(
    "That is the secret key. The publishable key is the other one.",
  );

  // The two keys the wrong way round: what passed is ticked, what is wrong is said, and nothing is saved.
  await one.getByLabel("Supabase address").fill(`${url}/rest/v1/`);
  await one.getByLabel("Publishable key").fill(serviceRoleKey);
  await one.getByLabel("Secret key").fill(anonKey);
  await one.getByRole("button", { name: "Connect" }).click();
  await expect(one.locator(".setup-said")).toHaveText(
    "That is the secret key. The publishable key goes here.",
  );
  await expect(done).toHaveText([/Reached it/]);

  await one.getByLabel("Publishable key").fill(anonKey);
  await one.getByLabel("Secret key").fill(serviceRoleKey);
  await one.getByText("The tables can’t be made with the keys alone?").click();
  const string = one.locator(".field", { hasText: "Postgres connection string" });
  await one.getByLabel("Postgres connection string").fill("hello");
  await one.getByLabel("Publishable key").focus();
  await expect(string.getByRole("alert")).toHaveText(/^That is not a connection string\./);
  await one.getByLabel("Postgres connection string").fill(databaseUrl);
  await one.getByRole("button", { name: "Connect" }).click();
  await expect(two.getByRole("heading", { name: "Choose a passcode" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(one).toBeHidden();

  // The way back: what was typed is still there, and going on again takes it as it is.
  await two.getByRole("button", { name: "Back" }).click();
  await expect(one).toBeVisible();
  await expect(two).toBeHidden();
  await expect(one.getByLabel("Publishable key")).toHaveValue(anonKey);
  await expect(one.getByLabel("Secret key")).toHaveValue(serviceRoleKey);
  await still(page);
  await one.getByRole("button", { name: "Connect" }).click();
  await expect(two.getByRole("heading", { name: "Choose a passcode" })).toBeVisible({
    timeout: 20_000,
  });

  // On the squares it is then asked for with: one that is not the same the second time is asked again.
  const squares = two.locator(".slots");
  const asked = async (what: string) => {
    await expect(two.getByRole("heading", { name: what, exact: true })).toBeVisible();
    await expect(squares).toHaveAccessibleName("0 of 6 digits");
  };
  await page.keyboard.type(PASSCODE);
  await asked("Once more");
  await page.keyboard.type("000000");
  await expect(two).toContainText("That was another one. From the start.");
  await asked("Choose a passcode");
  for (const digit of PASSCODE) await two.getByRole("button", { name: digit, exact: true }).click();
  await asked("Once more");
  await page.keyboard.type(PASSCODE);
  const last = three.getByRole("heading", { name: "Two small things" });
  await expect(last).toBeVisible({ timeout: 20_000 });
  await expect(three).toContainText("Two things to do on your server");
  // Back again, for another passcode: it is changed, and the first one opens nothing.
  await three.getByRole("button", { name: "Back" }).click();
  await still(page);
  for (const heading of ["Choose a passcode", "Once more"]) {
    await asked(heading);
    await page.keyboard.type("730291");
  }
  await expect(last).toBeVisible({ timeout: 20_000 });
  const device = { name: "Another device", kind: "web" };
  for (const [passcode, status] of [
    [PASSCODE, 401],
    ["730291", 200],
  ] as const)
    expect((await post(page.request, "/auth/passcode", { passcode, device })).status()).toBe(
      status,
    );
  await three.getByRole("switch", { name: "Note the weather" }).click();
  await expect(three.getByRole("switch", { name: "Note the weather" })).toBeChecked();
  await three.getByRole("button", { name: "Print the first edition" }).click();

  // Signed in already, on a page that can be written on; and what was chosen was kept.
  await inStep(page);
  await still(page);
  await print(page, "The first thought of all.");
  await expect(page.locator(".wheel")).toHaveText(/\d/);
  await inStep(page);
  expect((await db.query("select weather from fd_settings")).rows).toEqual([{ weather: true }]);
  await empty(db);
  await db.end();
});

test("the configuration is kept encrypted, and holds no key or passcode in the clear", async ({
  request,
}) => {
  await ensureSetup(request);
  const file = `${DATA_DIR}/config.json`;
  expect(existsSync(file)).toBe(true);
  const text = readFileSync(file, "utf8");
  expect(JSON.parse(text)).toMatchObject({ v: 1, alg: "aes-256-gcm" });
  const { anonKey, serviceRoleKey, databaseUrl } = stack();
  for (const secret of [anonKey, serviceRoleKey, databaseUrl, PASSCODE, "owner@feed.local"]) {
    expect(text).not.toContain(secret);
  }
});

test("once set up, setup is closed to everyone but the owner", async ({ page, request }) => {
  await ensureSetup(request);
  await page.goto("/setup");
  await expect(page).toHaveURL(/\/signin$/);

  const { url, anonKey, serviceRoleKey } = stack();
  const connection = { supabase_url: url, anon_key: anonKey, service_role_key: serviceRoleKey };
  for (const [path, data] of [
    ["/api/v1/setup/check", { ...connection, field: "anon_key" }],
    ["/api/v1/setup/connect", connection],
    ["/api/v1/setup/migrate", {}],
  ] as const) {
    const refused = await request.post(path, { data });
    expect(refused.status(), path).toBe(401);
    expect((await refused.json()).error.code).toBe("unauthorized");
  }
  expect((await request.get("/api/v1/setup/sql")).status()).toBe(401);
  const again = await request.post("/api/v1/setup/passcode", {
    data: { passcode: "000000", confirm: "000000" },
  });
  expect(again.status()).toBe(403);

  // The owner may: the database is checked again after an update, for one.
  const session = await signIn(page);
  const migrated = await page.request.post("/api/v1/setup/migrate", {
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  expect(await migrated.json()).toMatchObject({ ok: true, method: "connection", applied: [] });
  const sql = await page.request.get("/api/v1/setup/sql", {
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  expect(await sql.text()).toContain("create table if not exists public.fd_thoughts");
});

test("without a Postgres connection string the database is prepared through pg-meta", async ({
  request,
}) => {
  resetInstance();
  const { url, anonKey, serviceRoleKey } = stack();
  const connected = await request.post("/api/v1/setup/connect", {
    data: { supabase_url: url, anon_key: anonKey, service_role_key: serviceRoleKey },
  });
  expect(await connected.json()).toMatchObject({ ok: true, state: { stage: "database" } });
  const migrated = await request.post("/api/v1/setup/migrate", { data: {} });
  expect(await migrated.json()).toMatchObject({
    ok: true,
    method: "pg-meta",
    state: { stage: "passcode" },
  });
  resetInstance();
});
