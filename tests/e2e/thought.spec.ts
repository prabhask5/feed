// A thought on its own (spec 08): opening it, editing it and the versions that leaves,
// throwing it away and taking it back, the trash, pinning; and the feed being where it was
// left (spec 07).
import pg from "pg";
import type { Page } from "@playwright/test";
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
test.beforeEach(() => db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade"));
test.afterAll(() => db.end());

const field = (page: Page) => page.getByLabel("what’s on your mind");
const days = (page: Page) => page.locator(".days");
const sheet = (page: Page) => page.getByRole("dialog", { name: "A thought" });
const thought = (page: Page, words: string) => days(page).locator(".thought", { hasText: words });
const onServer = async (words: string) =>
  (
    await db.query(
      "select id, body, revision, pinned, deleted_at is not null as deleted, written_at from fd_thoughts where body like $1",
      [`%${words}%`],
    )
  ).rows;

async function open(page: Page, name?: string): Promise<void> {
  await signIn(page, name);
  await page.goto("/");
  await expect(field(page)).toBeFocused();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
}
async function stamp(page: Page, body: string): Promise<void> {
  await field(page).fill(body);
  await field(page).press("ControlOrMeta+Enter");
  await expect(thought(page, body)).toBeVisible();
}
/** Many days of thoughts, written straight into the database: enough to scroll through. */
const seed = (count: number) =>
  db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz)
     select gen_random_uuid(), (select id from auth.users where email = 'owner@feed.local'),
            'Seeded thought ' || g || '.', timestamptz '2026-06-01 12:00+00' - (g * 7 || ' hours')::interval, 'UTC'
     from generate_series(1, $1) g`,
    [count],
  );

test("a thought opens on its own at its own address, and closing it leaves the feed where it was", async ({
  page,
  context,
}) => {
  await seed(120);
  await open(page);
  await expect(days(page).locator(".thought").first()).toBeVisible();
  await page.evaluate(() => scrollTo(0, 2400));
  // A thought that is on screen (the feed also draws some above and below the window).
  const onScreen = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>(".days .thought")].find((row) => {
          const box = row.getBoundingClientRect();
          return box.top > 80 && box.bottom < innerHeight - 80;
        })?.dataset.thought,
    );
  await expect.poll(onScreen).toBeTruthy();
  const id = await onScreen();
  const target = days(page).locator(`.thought[data-thought="${id}"]`);
  const words = (await target.locator(".body").innerText()).trim();
  const before = await page.evaluate(() => scrollY);
  expect(before).toBeGreaterThan(1000);

  await target.getByRole("link", { name: "Open this thought" }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${id}$`));
  await expect(sheet(page)).toContainText(words);
  await sheet(page).getByRole("button", { name: "close" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  // The browser's Back closes it too.
  await target.getByRole("link", { name: "Open this thought" }).click();
  await expect(sheet(page)).toBeVisible();
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  expect(await page.evaluate(() => scrollY)).toBe(before);

  // By its address, in a window that was not on the journal: the thought, over the journal.
  const direct = await context.newPage();
  await direct.goto(`/t/${id}`);
  await expect(sheet(direct)).toContainText(words);
  await sheet(direct).getByRole("button", { name: "close" }).click();
  await expect(direct).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  await expect(field(direct)).toBeVisible();
  // And an address of no thought says so.
  await direct.goto("/t/0190a0c0-0000-7000-8000-000000000000");
  await expect(sheet(direct)).toContainText("This thought is not on this device.");
});

test("an edit keeps the version it replaces: the thought says it was edited, and shows what changed", async ({
  page,
}) => {
  await open(page);
  await stamp(page, "The heron was on the weir.");
  await expect.poll(async () => (await onServer("heron")).length).toBe(1);
  await thought(page, "heron").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "edit", exact: true }).click();
  await expect(sheet(page).getByLabel("the words")).toHaveValue("The heron was on the weir.");
  await sheet(page).getByLabel("the words").fill("   ");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page).getByRole("alert")).toHaveText("A thought needs some words.");
  await sheet(page).getByLabel("the words").fill("The heron was back on the weir today.");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page).locator(".thought .body")).toHaveText(
    "The heron was back on the weir today.",
  );

  await expect.poll(async () => (await onServer("heron"))[0]?.revision).toBe(2);
  const [{ id }] = await onServer("heron");
  expect(
    (await db.query("select revision, body from fd_thought_revisions where thought_id = $1", [id]))
      .rows,
  ).toEqual([{ revision: 1, body: "The heron was on the weir." }]);
  // What went is struck through, what came is marked, and the rest is as it was.
  await sheet(page).getByRole("button", { name: "edited once" }).click();
  const versions = sheet(page).getByRole("list", { name: "Earlier versions" });
  await expect(versions.locator("li").first().locator(".revision-diff")).toHaveText(
    "The heron was back on the weir.weir today.",
  );
  await expect(versions.locator("del")).toHaveText(["weir."]);
  await expect(versions.locator("ins")).toHaveText(["back ", "weir today."]);
  await sheet(page).getByRole("button", { name: "close" }).click();
  // On the page, the thought has its new words and a pencilled "ed.".
  await expect(thought(page, "back on the weir today.").locator(".ed")).toHaveText("ed.");
  // A second edit, with nothing changed, is not an edit.
  await thought(page, "heron").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "edit", exact: true }).click();
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page).getByRole("button", { name: "edited once" })).toBeVisible();
  expect((await onServer("heron"))[0].revision).toBe(2);
});

test("a thought thrown away can be taken back from a note, or from the trash, or deleted for good everywhere", async ({
  page,
  browser,
}) => {
  await open(page, "The phone");
  await stamp(page, "Kept in the end.");
  await stamp(page, "Deleted for good.");
  await expect.poll(async () => (await onServer("for good")).length).toBe(1);
  const other = await (await browser.newContext()).newPage();
  await open(other, "The desk");
  await expect(thought(other, "Deleted for good.")).toBeVisible();

  // Thrown away from its own sheet; taken back from the note.
  await thought(page, "Kept in the end.").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "throw away" }).click();
  await expect(thought(page, "Kept in the end.")).toHaveCount(0);
  const note = page.getByRole("status").filter({ hasText: "Thrown away." });
  await note.getByRole("button", { name: "undo" }).click();
  await expect(thought(page, "Kept in the end.")).toBeVisible();
  await expect(note).toHaveCount(0);

  // Thrown away again and left: it is in the trash, here and on the server.
  await thought(page, "Kept in the end.").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "throw away" }).click();
  await thought(page, "Deleted for good.").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "throw away" }).click();
  await expect(days(page).locator(".thought")).toHaveCount(0);
  await expect.poll(async () => (await onServer("Kept in the end"))[0]?.deleted).toBe(true);

  // Trash and signing out are in Settings, in the group "This journal".
  await page.getByRole("button", { name: "settings" }).click();
  await page
    .getByRole("dialog", { name: "Settings" })
    .getByRole("button", { name: "trash" })
    .click();
  const trash = page.getByRole("dialog", { name: "The trash" });
  await expect(trash.getByRole("listitem")).toHaveCount(2);
  await trash
    .getByRole("listitem")
    .filter({ hasText: "Kept in the end." })
    .getByRole("button", { name: "take back" })
    .click();
  await expect(trash.getByRole("listitem")).toHaveCount(1);
  // For good takes saying so twice.
  const doomed = trash.getByRole("listitem").filter({ hasText: "Deleted for good." });
  await doomed.getByRole("button", { name: "delete for good" }).click();
  await doomed.getByRole("button", { name: "yes, for good" }).click();
  await expect(trash.getByText("Nothing is in the trash.")).toBeVisible();
  await trash.getByRole("button", { name: "close" }).click();
  await expect(thought(page, "Kept in the end.")).toBeVisible();

  await expect.poll(async () => (await onServer("for good")).length).toBe(0);
  expect((await onServer("Kept in the end"))[0]).toMatchObject({ deleted: false });
  expect((await db.query("select table_name from fd_tombstones")).rows).toEqual([
    { table_name: "fd_thoughts" },
  ]);
  // The other device loses it too, and has the one that was taken back.
  const show = other.getByRole("button", { name: /from another device: show/ });
  await expect(async () => {
    // (The note may go by itself between being seen and being pressed: the press is not waited on.)
    if (await show.isVisible()) await show.click({ timeout: 1000 }).catch(() => {});
    await expect(thought(other, "Deleted for good.")).toHaveCount(0, { timeout: 1000 });
    await expect(thought(other, "Kept in the end.")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await other.context().close();
});

test("a device that was away while a thought was deleted for good loses it when it is back", async ({
  page,
  browser,
}) => {
  await open(page, "The phone");
  await stamp(page, "Above it.");
  await stamp(page, "Gone while away.");
  await stamp(page, "Below it.");
  await expect.poll(async () => (await onServer("Gone while away")).length).toBe(1);
  const away = await browser.newContext();
  const other = await away.newPage();
  await open(other, "The desk");
  await expect(thought(other, "Gone while away.")).toBeVisible();

  // The desk is off the network while the phone throws the thought away and deletes it for
  // good: all the desk will ever hear is that the thought is no more.
  await away.setOffline(true);
  await thought(page, "Gone while away.").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "throw away" }).click();
  // Trash and signing out are in Settings, in the group "This journal".
  await page.getByRole("button", { name: "settings" }).click();
  await page
    .getByRole("dialog", { name: "Settings" })
    .getByRole("button", { name: "trash" })
    .click();
  const trash = page.getByRole("dialog", { name: "The trash" });
  await trash.getByRole("button", { name: "delete for good" }).click();
  await trash.getByRole("button", { name: "yes, for good" }).click();
  await expect.poll(async () => (await onServer("Gone while away")).length).toBe(0);

  await away.setOffline(false);
  const show = other.getByRole("button", { name: /from another device: show/ });
  await expect(async () => {
    // (The note may go by itself between being seen and being pressed: the press is not waited on.)
    if (await show.isVisible()) await show.click({ timeout: 1000 }).catch(() => {});
    await expect(thought(other, "Gone while away.")).toHaveCount(0, { timeout: 1000 });
  }).toPass({ timeout: 40_000 });
  // The thoughts either side of it are there, each once.
  await expect(thought(other, "Above it.")).toHaveCount(1);
  await expect(thought(other, "Below it.")).toHaveCount(1);
  await away.close();
});

test("a thought swiped to the left is thrown away, and can be taken back", async ({ page }) => {
  await open(page);
  await stamp(page, "Swiped away.");
  await stamp(page, "Only nudged.");
  const swipe = (words: string, by: number) =>
    thought(page, words).evaluate((row, distance) => {
      const box = row.getBoundingClientRect();
      const at = (type: string, dx: number) =>
        row.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 5,
            pointerType: "touch",
            clientX: box.left + box.width - 20 + dx,
            clientY: box.top + 20,
          }),
        );
      at("pointerdown", 0);
      for (let dx = -10; dx >= distance; dx -= 10) at("pointermove", dx);
      const moved = row.style.transform;
      at("pointerup", distance);
      return moved;
    }, by);
  // A little way is not enough, and the thought goes back where it was.
  expect(await swipe("Only nudged.", -60)).toBe("translateX(-60px)");
  await expect(thought(page, "Only nudged.")).toBeVisible();
  expect(await thought(page, "Only nudged.").evaluate((row) => row.style.transform)).toBe("");

  await swipe("Swiped away.", -160);
  await expect(thought(page, "Swiped away.")).toHaveCount(0);
  await page
    .getByRole("status")
    .filter({ hasText: "Thrown away." })
    .getByRole("button", { name: "undo" })
    .click();
  await expect(thought(page, "Swiped away.")).toBeVisible();
  await expect.poll(async () => (await onServer("Swiped away"))[0]?.deleted).toBe(false);
});

test("a pinned thought is on the strip above today, on every device", async ({ page }) => {
  await open(page);
  await stamp(page, "Kept where it can be found again.");
  const strip = page.getByRole("region", { name: "Pinned" }).getByRole("button");
  await expect(strip).toHaveCount(0);
  await thought(page, "Kept where").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "pin", exact: true }).click();
  await expect(sheet(page).getByRole("button", { name: "unpin" })).toBeVisible();
  await sheet(page).getByRole("button", { name: "close" }).click();
  await expect(strip).toHaveText(["Kept where it can be found again."]);
  await expect.poll(async () => (await onServer("Kept where"))[0]?.pinned).toBe(true);
  await thought(page, "Kept where").getByRole("link", { name: "Open this thought" }).click();
  await sheet(page).getByRole("button", { name: "unpin" }).click();
  await sheet(page).getByRole("button", { name: "close" }).click();
  await expect(strip).toHaveCount(0);
});

test("opened again within the hour the feed is where it was left; after that, at today", async ({
  page,
  context,
}) => {
  await seed(200);
  await open(page);
  await expect(days(page).locator(".thought").first()).toBeVisible();
  await page.evaluate(() => scrollTo(0, 5200));
  // The thought at the top of the window, and how far it is from the top.
  const top = () =>
    page.evaluate(() => {
      const row = [...document.querySelectorAll<HTMLElement>(".days .thought")].find(
        (el) => el.getBoundingClientRect().bottom > 0,
      );
      return { id: row?.dataset.thought, at: Math.round(row?.getBoundingClientRect().top ?? 0) };
    });
  await expect.poll(async () => (await top()).id).toBeTruthy();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("fd-place"))).not.toBeNull();
  const left = await top();

  const again = await context.newPage();
  await again.goto("/");
  const topOf = (p: Page) =>
    p.evaluate(() => {
      const row = [...document.querySelectorAll<HTMLElement>(".days .thought")].find(
        (el) => el.getBoundingClientRect().bottom > 0,
      );
      return { id: row?.dataset.thought, at: Math.round(row?.getBoundingClientRect().top ?? 0) };
    });
  await expect.poll(async () => (await topOf(again)).id, { timeout: 15_000 }).toBe(left.id);
  await expect.poll(async () => Math.abs((await topOf(again)).at - left.at)).toBeLessThanOrEqual(2);
  await again.close();

  // Left for more than an hour, the app opens at today, with the cursor.
  await page.evaluate(() => {
    const place = JSON.parse(localStorage.getItem("fd-place")!);
    localStorage.setItem("fd-place", JSON.stringify({ ...place, time: Date.now() - 61 * 60_000 }));
  });
  const later = await context.newPage();
  await later.goto("/");
  await expect(days(later).locator(".thought").first()).toBeVisible();
  await later.waitForTimeout(500);
  expect(await later.evaluate(() => scrollY)).toBe(0);
  await expect(field(later)).toBeFocused();
});

test("a thought's own address opens with the network off", async ({ page, context }) => {
  await open(page);
  await stamp(page, "Read on a train, in a tunnel.");
  const id = await thought(page, "tunnel").getAttribute("data-thought");
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 30_000 },
    )
    .toBe("activated");
  await context.setOffline(true);
  const offline = await context.newPage();
  await offline.goto(`/t/${id}`);
  await expect(sheet(offline)).toContainText("Read on a train, in a tunnel.");
  await offline.close();
  await context.setOffline(false);
});
