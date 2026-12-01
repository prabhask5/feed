// The app as an app (spec 16): installable, and open with no network after one visit.
import { readFileSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { ensureSetup, signIn } from "../support/journal.ts";
import { fromRoot } from "../support/paths.ts";
import { expect, test } from "./support/fixtures.ts";

test("the page says it is an app: a manifest, icons, launch images, the paper's colour", async ({
  page,
  request,
}) => {
  await page.goto("/demo");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href!)).json();
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons)
    expect((await request.get(icon.src)).status(), icon.src).toBe(200);
  expect(await page.locator('link[rel="apple-touch-startup-image"]').count()).toBe(32);
  expect(await page.locator('link[rel="apple-touch-icon"]').count()).toBe(1);
  expect(await page.locator('meta[name="theme-color"]').count()).toBe(2);
  expect(await page.locator('meta[name="viewport"]').getAttribute("content")).toContain(
    "viewport-fit=cover",
  );
});

test("after one visit the app opens with no network at all", async ({ page, context }) => {
  await page.goto("/demo");
  await expect(page.locator(".thought").first()).toBeVisible();
  // The worker registers once the page is at rest, then fetches what it keeps.
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      {
        timeout: 20_000,
      },
    )
    .toBe("activated");

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByLabel("what’s on your mind")).toBeFocused();
  await expect(page.locator(".thought").first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
  // The page is drawn in its own faces, from the device.
  expect(await page.evaluate(() => document.fonts.check('17px "Fraunces"'))).toBe(true);
  await page.goto("/design/lock");
  await expect(page.getByRole("button", { name: "4" })).toBeVisible();
  await context.setOffline(false);
});

test("the worker keeps the app's own files and nothing of the API", async ({ page, request }) => {
  // Signed in, so that the home page is a page and not the way to the passcode.
  await ensureSetup(request);
  await signIn(page);
  await page.goto("/");
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      {
        timeout: 20_000,
      },
    )
    .toBe("activated");
  const kept = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith("feed-"));
    const cache = await caches.open(names[0]!);
    return {
      caches: names.length,
      paths: (await cache.keys()).map((request) => new URL(request.url).pathname),
    };
  });
  expect(kept.caches).toBe(1);
  expect(kept.paths).toContain("/");
  expect(kept.paths).toContain("/demo");
  expect(kept.paths).toContain("/workers/feed.js");
  expect(kept.paths.some((path) => path.endsWith(".woff2"))).toBe(true);
  expect(kept.paths.some((path) => path.includes("watercolour-day"))).toBe(true);
  expect(kept.paths.some((path) => path.startsWith("/api/"))).toBe(false);
});

test("a new edition waits until the app is closed, says so, and is in place at the next launch", async ({
  browser,
}) => {
  // The second build: the same worker, under a new edition's name, put where the server
  // serves it from, as a deployment would.
  const served = fromRoot("apps/web/.next/standalone/apps/web/public/sw.js");
  const build = readFileSync(fromRoot("apps/web/.next/BUILD_ID"), "utf8").trim();
  const original = readFileSync(served, "utf8");
  expect(original).toContain(`feed-${build}`);
  const context = await browser.newContext();
  const state = (page: Page) =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return {
        active: registration?.active?.state,
        waiting: registration?.waiting?.state ?? null,
        caches: (await caches.keys()).filter((name) => name.startsWith("feed-")).sort(),
      };
    });
  try {
    const first = await context.newPage();
    await first.goto("/demo");
    await expect(first.locator(".thought").first()).toBeVisible();
    await expect
      .poll(async () => (await state(first)).active, { timeout: 20_000 })
      .toBe("activated");
    // Open under the first edition's worker.
    await first.reload();
    await expect(first.locator(".thought").first()).toBeVisible();
    expect(await first.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

    writeFileSync(served, original.replaceAll(`feed-${build}`, `feed-${build}-next`));
    await first.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    // Mid-session nothing changes hands: the new edition waits, and a note says it is there.
    await expect(
      first.getByText("A fresh edition is ready. It will be here the next time you open Feed."),
    ).toBeVisible({ timeout: 30_000 });
    expect(await state(first)).toEqual({
      active: "activated",
      waiting: "installed",
      caches: [`feed-${build}`, `feed-${build}-next`],
    });
    await first.getByLabel("what’s on your mind").fill("Still the same session.");
    await expect(first.locator(".thought").first()).toBeVisible();

    // The app is closed, and opened again: the new edition is in charge and the old one is gone.
    await first.close();
    const next = await context.newPage();
    await next.goto("/demo");
    await expect(next.locator(".thought").first()).toBeVisible();
    await expect
      .poll(() => state(next), { timeout: 20_000 })
      .toEqual({ active: "activated", waiting: null, caches: [`feed-${build}-next`] });
  } finally {
    writeFileSync(served, original);
    await context.close();
  }
});
