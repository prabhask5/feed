// The journal with the network off (spec 16), on the phone it is made for: after one launch
// online, every screen there is opens, reads and writes with no network at all.
import type { Page } from "@playwright/test";
import { expect, test } from "../e2e/support/fixtures.ts";
import { JOURNAL_URL } from "../playwright.config.ts";
import { clearLockout, ensureSetup, PASSCODE } from "../support/journal.ts";

test.use({ baseURL: JOURNAL_URL });
test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: JOURNAL_URL });
  await ensureSetup(request);
  await request.dispose();
});

const field = (page: Page) => page.getByLabel("what’s on your mind");
// (A thought's own words, not their echo on a year's title page.)
const latest = (page: Page) => page.locator(".days .thought .body");
const mark = `o${Date.now().toString(36)}`;

test("after one launch online, the journal opens, reads, writes and locks with the network off", async ({
  page,
  context,
}) => {
  // The one launch online: sign in on the pad, write a thought, let the app settle.
  clearLockout();
  await page.goto("/signin");
  await expect(page.getByRole("button", { name: "1", exact: true })).toBeEnabled();
  await page.keyboard.type(PASSCODE);
  await expect(field(page)).toBeFocused();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
  await field(page).fill(`Written with a network. ${mark}`);
  await field(page).press("ControlOrMeta+Enter");
  await expect(page.locator(".sync-note")).toHaveText("");
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 30_000 },
    )
    .toBe("activated");
  // Everything the app keeps for later has been fetched.
  await expect
    .poll(
      () =>
        page.evaluate(
          async () => (await (await caches.open((await caches.keys())[0]!)).keys()).length,
        ),
      { timeout: 30_000 },
    )
    .toBeGreaterThan(20);

  await context.setOffline(true);
  const requests: string[] = [];
  context.on("requestfailed", (request) => requests.push(request.url()));

  // Opened again: the cursor is there, and so is the thought.
  await page.reload();
  await expect(field(page)).toBeFocused();
  await expect(latest(page).getByText(`Written with a network. ${mark}`)).toBeVisible();
  // Written with no network: saved, shown, and waiting.
  await field(page).fill(`Written with none. ${mark}`);
  await field(page).press("ControlOrMeta+Enter");
  await expect(latest(page).getByText(`Written with none. ${mark}`)).toBeVisible();
  await expect(page.locator(".sync-note")).toHaveText("1 thought waiting to be sent.");

  // Search (spec 11): its index is made on the device, from the device, and asked there.
  const search = await context.newPage();
  await search.goto(`/search?q=${encodeURIComponent(`"with none" ${mark}`)}`);
  await expect(search.locator(".histogram figcaption [role=status]")).toHaveText("1 thought found");
  await expect(search.locator(".search .thought .body")).toHaveText(`Written with none. ${mark}`);
  expect(await search.locator(".search mark.swiped").allTextContents()).toEqual([
    "with none",
    mark,
  ]);
  await search.close();
  // The almanac (spec 12) is counted on the device.
  const almanac = await context.newPage();
  await almanac.goto("/almanac");
  await expect(almanac.locator(".ledger div").first()).toContainText("thoughts");
  await expect(almanac.getByRole("table", { name: "Thoughts in each year" })).toBeAttached();
  await almanac.close();
  // And every doorway opens on what the device holds.
  const explore = await context.newPage();
  await explore.goto("/explore");
  await expect(explore.locator(".doors li")).toHaveCount(8);
  await explore.close();
  for (const [door, title, sign] of [
    ["today", "On this day", ".quiet"],
    ["riffle", "Riffle", ".explore .thought"],
    ["places", "Places", ".map-drawing .coast"],
    ["clock", "The clock", ".hours .chip:not([disabled])"],
    ["index", "The index", ".index-part"],
    [`word&word=${mark}`, "Word lens", `[role=status]:has-text("is in 2 thoughts")`],
    ["sketches", "Sketchbook", ".sheet-said, .contact-sheet"],
    ["threads", "Threads", ".sheet-said, .thread"],
  ] as const) {
    const room = await context.newPage();
    await room.goto(`/explore?door=${door}`);
    await expect(room.getByRole("heading", { name: title }), door).toBeVisible();
    await expect(room.locator(sign).first(), door).toBeVisible();
    await room.close();
  }

  // Locked at once, the app opens to its pad and the passcode is checked on the device.
  await page.evaluate(() =>
    localStorage.setItem(
      "fd-lock",
      JSON.stringify({ ...JSON.parse(localStorage.getItem("fd-lock")!), after: 0, asked: true }),
    ),
  );
  const locked = await context.newPage();
  await locked.goto("/");
  await expect(locked.locator(".cover .lock-dots")).toBeVisible();
  await expect(locked.getByText(mark)).toHaveCount(0);
  for (const digit of PASSCODE)
    await locked.getByRole("button", { name: digit, exact: true }).click();
  await expect(latest(locked).getByText(`Written with none. ${mark}`)).toBeVisible();
  await locked.close();

  // The other screens there are: the demo and the design's.
  for (const [path, sign] of [
    ["/demo", ".thought"],
    ["/design/lock", ".keypad"],
    ["/design/search", ".search-field"],
    ["/design/almanac", ".book"],
  ] as const) {
    const other = await context.newPage();
    await other.goto(path);
    await expect(other.locator(sign).first(), path).toBeVisible();
    await other.close();
  }
  // Nothing was asked of a network that was not there.
  expect(requests).toEqual([]);

  // The network comes back, and what was written goes.
  await context.setOffline(false);
  await expect(page.locator(".sync-note")).toHaveText("", { timeout: 20_000 });
});
