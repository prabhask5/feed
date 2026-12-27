// FEED_DEMO_ONLY=true (spec 18): no setup, no Supabase, the demo archive only.
import { DEMO_ONLY_URL } from "../playwright.config.ts";
import { expect, test } from "./support/fixtures.ts";

test.use({ baseURL: DEMO_ONLY_URL });

// One page per address: in Playwright's WebKit a second navigation within a second of a
// page's load can leave the new document short of its own `load` (ARCHITECTURE.md § Outside programs).
for (const path of [
  "/",
  "/setup",
  "/paper/2024-05-06",
  "/settings",
  "/t/0190a0c0-0000-7000-8000-000000000000",
]) {
  test(`${path} is the demo’s`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`^${DEMO_ONLY_URL}/demo(/|$)`));
    await expect(page.locator(".wheel")).toHaveText(/\d/);
    // There is nothing to go back to.
    await expect(page.getByRole("button", { name: "Journeys" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Exit" })).toHaveCount(0);
  });
}

test("the pressroom stays: it is invented too", async ({ page }) => {
  await page.goto("/design/press");
  await expect(page).toHaveURL(`${DEMO_ONLY_URL}/design/press`);
  await expect(page.getByRole("heading", { name: "The press" })).toBeVisible();
});

test("the demo talks to nothing but its own pages", async ({ page }) => {
  const requests: URL[] = [];
  page.on("request", (request) => requests.push(new URL(request.url())));
  await page.goto("/");
  await expect(page.locator(".wheel")).toHaveText(/\d/);
  await page.waitForLoadState("networkidle");
  expect(requests.length).toBeGreaterThan(0);
  for (const url of requests) {
    expect(url.origin, url.href).toBe(DEMO_ONLY_URL);
    expect(url.pathname, url.href).not.toMatch(/^\/api\/|\/(rest|auth|realtime)\/v1/);
  }
});

test("no API answers except the health check", async ({ request }) => {
  const health = await request.get("/api/v1/health");
  expect(await health.json()).toEqual({ status: "ok", mode: "demo", checks: {} });

  for (const path of ["/api/v1/auth/passcode", "/api/v1/thoughts", "/api/v1/setup/state"]) {
    const response = await request.post(path, { data: {} });
    expect(response.status(), path).toBe(404);
    expect((await response.json()).error.code).toBe("demo_only");
  }
});
