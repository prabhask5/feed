// The setup wizard (spec 02, 05) on an instance nobody has set up, against the local stack.
import { existsSync, readFileSync } from "node:fs";
import {
  DATA_DIR,
  ensureSetup,
  PASSCODE,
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

test("an instance nobody has set up leads every page to the wizard, which sets it up", async ({
  page,
}) => {
  resetInstance();
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await expect(page.getByRole("heading", { name: "Connect your Supabase" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Steps" }).locator("[aria-current]")).toHaveText(
    /1\. Connect/,
  );

  // The two keys the wrong way round: each check says what is wrong, and nothing is saved.
  const { url, anonKey, serviceRoleKey, databaseUrl } = stack();
  await page.getByLabel("Supabase URL").fill(`${url}/rest/v1/`);
  await page.getByLabel("Anon key").fill(serviceRoleKey);
  await page.getByLabel("Service role key").fill(anonKey);
  await page.getByRole("button", { name: "Check and save" }).click();
  await expect(
    page.getByText("That is the service_role key. The anon key goes here."),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connect your Supabase" })).toBeVisible();

  await page.getByLabel("Anon key").fill(anonKey);
  await page.getByLabel("Service role key").fill(serviceRoleKey);
  await page.getByLabel("Postgres connection string (optional)").fill(databaseUrl);
  await page.getByRole("button", { name: "Check and save" }).click();

  await expect(page.getByRole("heading", { name: "Prepare the database" })).toBeVisible();
  await page.getByRole("button", { name: "Prepare it" }).click();

  await expect(page.getByRole("heading", { name: "Choose a passcode" })).toBeVisible();
  await page.getByLabel("Passcode").fill(PASSCODE);
  await page.getByLabel("Once more").fill("271828");
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page.locator("[role=alert]:not(#__next-route-announcer__)")).toHaveText(
    "The two passcodes are not the same.",
  );
  await page.getByLabel("Once more").fill(PASSCODE);
  await page.getByRole("button", { name: "Keep it" }).click();

  // Set up: the wizard is over, and the way in is the passcode.
  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.locator(".lock-dots")).toHaveAccessibleName("no of six digits entered");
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
