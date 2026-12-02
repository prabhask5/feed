// The day's nudge (spec 13), as far as a browser under test can show it: it is off until
// asked for, a device keeps and forgets its subscription with the server, and a push that
// arrives is shown as the same generic words every time, with nothing of the journal in it.
import pg from "pg";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
test.beforeEach(() => db.query("truncate fd_push_subscriptions, fd_settings cascade"));
test.afterAll(async () => {
  await db.query("truncate fd_push_subscriptions, fd_settings cascade");
  await db.end();
});

test("nudges are off until asked for; a device's subscription is kept once, tied to the device, and forgotten", async ({
  page,
  playwright,
  baseURL,
}) => {
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  const session = await signIn(page);
  await page.goto("/");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "settings" }).click();
  const button = page
    .getByRole("dialog", { name: "Settings" })
    .getByRole("button", { name: "nudge me once a day" });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  // Nothing is asked of the browser, and nothing is kept, until that button is pressed.
  expect(
    await page.evaluate(() => ("Notification" in window ? Notification.permission : "default")),
  ).not.toBe("granted");
  expect((await db.query("select count(*)::int as n from fd_push_subscriptions")).rows[0].n).toBe(
    0,
  );

  const owner = { Authorization: `Bearer ${session.access_token}` };
  const key = await (await page.request.get("/api/v1/push/key", { headers: owner })).json();
  // The uncompressed P-256 point, base64url: 65 bytes, the first of them 4.
  const point = Buffer.from(key.key, "base64url");
  expect([point.length, point[0]]).toEqual([65, 4]);
  expect((await (await page.request.get("/api/v1/push/key", { headers: owner })).json()).key).toBe(
    key.key,
  );

  const subscription = {
    endpoint: "https://push.example.com/send/abc",
    keys: { p256dh: "BPubKey", auth: "secret" },
  };
  for (let i = 0; i < 2; i++) {
    const kept = await page.request.post("/api/v1/push/subscription", {
      headers: owner,
      data: subscription,
    });
    expect(await kept.json()).toEqual({ ok: true });
  }
  const rows = (
    await db.query(
      "select s.endpoint, d.name from fd_push_subscriptions s left join fd_devices d on d.id = s.device_id",
    )
  ).rows;
  expect(rows).toEqual([{ endpoint: subscription.endpoint, name: "A test browser" }]);
  // Not over plain HTTP, not without keys, not by a stranger, and not by a token (a token is no device).
  const refused = async (
    data: unknown,
    headers: Record<string, string> | undefined,
    status: number,
  ) =>
    expect((await page.request.post("/api/v1/push/subscription", { headers, data })).status()).toBe(
      status,
    );
  await refused({ ...subscription, endpoint: "http://push.example.com/x" }, owner, 400);
  await refused({ endpoint: subscription.endpoint }, owner, 400);
  const stranger = await playwright.request.newContext({ baseURL });
  expect((await stranger.post("/api/v1/push/subscription", { data: subscription })).status()).toBe(
    401,
  );
  expect((await stranger.get("/api/v1/push/key")).status()).toBe(401);
  await stranger.dispose();
  const { token, id } = await (
    await page.request.post("/api/v1/tokens", { headers: owner, data: { name: "No device" } })
  ).json();
  await refused(subscription, { Authorization: `Bearer ${token}` }, 403);
  await page.request.delete(`/api/v1/tokens/${id}`, { headers: owner });

  const gone = await page.request.delete("/api/v1/push/subscription", {
    headers: owner,
    data: { endpoint: subscription.endpoint },
  });
  expect(await gone.json()).toEqual({ ok: true });
  expect((await db.query("select count(*)::int as n from fd_push_subscriptions")).rows[0].n).toBe(
    0,
  );
});

test("a push that arrives is shown as the same few words, and a tap opens the blank page with a card", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium" || test.info().project.name.includes("iphone"),
    "reason: Playwright reaches into a service worker only in Chromium",
  );
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await signIn(page);
  await page.goto("/");
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 20_000 },
    )
    .toBe("activated");
  // A push event is made inside the service worker itself, with no data, as the server's
  // pushes have none; what the worker asks the browser to show is caught on the way.
  // (Headless Chromium shows no notifications, so the browser's own part is not seen here.)
  const [worker] = context.serviceWorkers();
  expect(worker).toBeDefined();
  const shown = await worker!.evaluate(async () => {
    // (This runs in the worker; the test's own types know nothing of a worker's world.)
    const scope = self as unknown as {
      registration: {
        showNotification: (
          title: string,
          options?: { body?: string; tag?: string },
        ) => Promise<void>;
      };
      dispatchEvent: (event: Event) => boolean;
      PushEvent: new (type: string) => Event;
    };
    const asked: [string, string | undefined, string | undefined][] = [];
    scope.registration.showNotification = async (title, options) => {
      asked.push([title, options?.body, options?.tag]);
    };
    for (let i = 0; i < 2; i++) scope.dispatchEvent(new scope.PushEvent("push"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return asked;
  });
  // The same words each time, under one tag, so that a second replaces the first.
  expect(shown).toEqual([
    ["Feed", "A blank page is waiting.", "nudge"],
    ["Feed", "A blank page is waiting.", "nudge"],
  ]);

  // What a tap opens: the composer, with a card though cards are off.
  await page.goto("/new?card=1", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/\?card=1$/);
  await expect(page.getByLabel("what’s on your mind")).toBeFocused();
  await expect(page.locator(".composer .card")).toBeVisible({ timeout: 15_000 });
});
