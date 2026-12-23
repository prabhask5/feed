// The composer on the journal's page (spec 08): stamping, drafts, another moment than now,
// and what is and is not drawn as markup.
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
  await db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade");
});
test.afterAll(() => db.end());

// In Playwright's WebKit a page navigated again while it is still busy can stay short of its
// `load` for ever (ARCHITECTURE.md § Outside programs). What these tests wait for is on the page, not the event.
const RELOAD = { waitUntil: "domcontentloaded" } as const;
const field = (page: Page) => page.getByLabel("what’s on your mind");
const days = (page: Page) => page.locator(".days");
const onServer = async (words: string) =>
  (
    await db.query(
      "select body, tz, source, written_at, local_date::text, tags from fd_thoughts where body like $1 order by written_at",
      [`%${words}%`],
    )
  ).rows;
async function open(page: Page): Promise<void> {
  await signIn(page);
  await page.goto("/");
  await expect(field(page)).toBeFocused();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
}

test("a stamp saves the words, where and when; and the composer is ready for the next at once", async ({
  page,
}) => {
  await open(page);
  // From the key that stamps to the next frame: by then the field is empty and has the cursor.
  await page.evaluate(() => {
    addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Enter" || "ready" in window) return;
        const pressed = performance.now();
        requestAnimationFrame(() => {
          const composer = document.getElementById("thought") as HTMLTextAreaElement;
          (window as unknown as { ready: object }).ready = {
            ms: performance.now() - pressed,
            empty: composer.value === "",
            focused: document.activeElement === composer,
          };
        });
      },
      { capture: true },
    );
  });
  const before = Date.now();
  await field(page).fill("The heron was back on the weir. #walk");
  await field(page).press("ControlOrMeta+Enter");
  await expect(days(page).locator(".thought").first()).toContainText(
    "The heron was back on the weir.",
  );
  const ready = await page.evaluate(
    () => (window as unknown as { ready: { ms: number; empty: boolean; focused: boolean } }).ready,
  );
  expect(ready).toMatchObject({ empty: true, focused: true });
  expect(ready.ms).toBeLessThan(100);

  await expect.poll(async () => (await onServer("heron")).length).toBe(1);
  const [row] = await onServer("heron");
  expect(row).toMatchObject({
    body: "The heron was back on the weir. #walk",
    tz: await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone),
    source: "app",
    tags: ["walk"],
  });
  expect(new Date(row.written_at).getTime()).toBeGreaterThanOrEqual(before - 1000);
  expect(new Date(row.written_at).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  // The Stamp button does the same, and an empty field stamps nothing.
  await page.getByRole("button", { name: "Stamp" }).click();
  await field(page).fill("   ");
  await page.getByRole("button", { name: "Stamp" }).click();
  await field(page).fill("Pressed, not typed.");
  await page.getByRole("button", { name: "Stamp" }).click();
  await expect(days(page).locator(".thought")).toHaveCount(2);
  await expect(field(page)).toBeFocused();
});

test("a thought begun and not stamped is there when the app is opened again, in room kept for it", async ({
  page,
  context,
}) => {
  await open(page);
  const draft =
    "A thought half written,\non more lines\nthan the composer\nstarts with,\nand not yet\nstamped.";
  await field(page).fill(draft);
  const height = await page
    .locator(".composer .grow")
    .evaluate((el) => el.getBoundingClientRect().height);
  expect(height).toBeGreaterThan(120);
  // Kept a moment after the last key.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const open = indexedDB.open("feed");
            open.onsuccess = () => {
              const read = open.result.transaction("meta").objectStore("meta").get("draft");
              read.onsuccess = () => {
                resolve(read.result ?? null);
                open.result.close();
              };
            };
          }),
      ),
    )
    .toBe(draft);

  // The app is opened again. The field has its room before the draft is back in it: where
  // the feed starts is where it started.
  await page.reload(RELOAD);
  const top = () =>
    page.locator(".sync-note").evaluate((el) => Math.round(el.getBoundingClientRect().top));
  const first = await top();
  await expect(field(page)).toHaveValue(draft);
  await expect(field(page)).toBeFocused();
  expect(await top()).toBe(first);
  expect(
    await page.locator(".composer .grow").evaluate((el) => el.getBoundingClientRect().height),
  ).toBe(height);

  // Typed and put away in the same breath: what was typed last is not left to a timer.
  const other = await context.newPage();
  await other.goto("/");
  await expect(field(other)).toHaveValue(draft);
  await field(other).pressSequentially(" And more.");
  // The app is put away (the app switcher, another tab) and then closed.
  await other.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  // Kept at once, well inside the 300 ms a key waits otherwise.
  await other.waitForTimeout(120);
  const kept = await other.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open("feed");
        open.onsuccess = () => {
          const read = open.result.transaction("meta").objectStore("meta").get("draft");
          read.onsuccess = () => {
            resolve(read.result ?? null);
            open.result.close();
          };
        };
      }),
  );
  expect(kept).toBe(`${draft} And more.`);
  await other.close();
  const third = await context.newPage();
  await third.goto("/");
  await expect(field(third)).toHaveValue(`${draft} And more.`);

  // Stamped, it is a thought and no longer a draft.
  await field(third).press("ControlOrMeta+Enter");
  await expect(field(third)).toHaveValue("");
  await expect(days(third).locator(".thought").first()).toContainText("A thought half written,");
  await third.close();
  await page.reload(RELOAD);
  await expect(field(page)).toBeFocused();
  await expect(days(page).locator(".thought").first()).toBeVisible();
  await expect(field(page)).toHaveValue("");
  expect(
    await page.locator(".composer .grow").evaluate((el) => el.getBoundingClientRect().height),
  ).toBeLessThan(height);
});

test("a thought can be given the moment it was written, and goes on that day's page", async ({
  page,
}) => {
  await open(page);
  const when = page.getByRole("button", { name: "Written now. Change the moment" });
  await expect(when).toHaveText("now");
  await when.click();
  const sheet = page.getByRole("dialog", { name: "When it was written" });
  // Not a day that has not come.
  await sheet.getByLabel("the day").fill("2999-01-01");
  await sheet.getByRole("button", { name: "Then" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("That has not happened yet.");
  await sheet.getByLabel("the day").fill("2026-01-15");
  await sheet.getByLabel("the time").fill("08:30");
  await sheet.getByRole("button", { name: "Then" }).click();
  await expect(sheet).toBeHidden();
  await expect(
    page.getByRole("button", { name: /^Written 15 Jan 2026, 08:30\. Change the moment$/ }),
  ).toHaveText("15 Jan 2026, 08:30");

  await field(page).fill("Found in an old notebook, and written then.");
  await field(page).press("ControlOrMeta+Enter");
  // The next thought is of now again.
  await expect(page.getByRole("button", { name: "Written now. Change the moment" })).toBeVisible();
  const heading = days(page).getByRole("heading", { name: "Thursday, the 15th of January" });
  await expect(heading).toBeVisible();
  await expect(
    days(page).locator(".thought", { hasText: "Found in an old notebook" }).locator(".stamp"),
  ).toContainText("08:30");

  await expect.poll(async () => (await onServer("old notebook")).length).toBe(1);
  const [row] = await onServer("old notebook");
  expect(row.local_date).toBe("2026-01-15");
  // Half past eight on the clock of the device that wrote it.
  const local = await page.evaluate(
    (at) => new Date(at).toTimeString().slice(0, 5),
    new Date(row.written_at).toISOString(),
  );
  expect(local).toBe("08:30");

  // And one of now goes above it, on today's page.
  await field(page).fill("And this one is of now.");
  await field(page).press("ControlOrMeta+Enter");
  await expect(days(page).locator(".thought").first()).toContainText("And this one is of now.");
});

test("emphasis and tags are drawn; nothing else in a thought is markup", async ({ page }) => {
  await open(page);
  const body =
    '<img src=x onerror="window.pwned=1"> <b>bold</b> and *really* so. #tag, see https://example.com/page#section and a#b and 2 * 3 * 4\n<script>window.pwned=2</script> #Another_one';
  await field(page).fill(body);
  await field(page).press("ControlOrMeta+Enter");
  const thought = days(page).locator(".thought", { hasText: "bold" });
  await expect(thought).toBeVisible();
  // Every character is there as it was typed, but the stars of the emphasis.
  await expect(thought.locator(".body")).toHaveText(body.replace("*really*", "really"), {
    useInnerText: true,
  });
  await expect(thought.locator(".body em")).toHaveText(["really"]);
  await expect(thought.locator(".body .tag")).toHaveText(["#tag", "#Another_one"]);
  await expect(thought.locator(".body img, .body b, .body script, .body a")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { pwned?: number }).pwned),
  ).toBeUndefined();
  // The same after it has been to the server and back.
  await expect.poll(async () => (await onServer("bold")).length).toBe(1);
  expect((await onServer("bold"))[0].tags).toEqual(["tag", "another_one"]);
  await page.reload(RELOAD);
  await expect(
    days(page).locator(".thought", { hasText: "bold" }).locator(".body .tag"),
  ).toHaveText(["#tag", "#Another_one"]);
  expect(
    await page.evaluate(() => (window as unknown as { pwned?: number }).pwned),
  ).toBeUndefined();
});

test("the keyboard coming up and going away moves nothing: the composer stays where it is, in view", async ({
  page,
}) => {
  test.skip(
    !test.info().project.name.includes("iphone"),
    "reason: the keyboard is a phone's; it is played here by the window growing shorter, as it does to a page when one comes up",
  );
  await open(page);
  await field(page).fill("Half a thought, with the keyboard up.");
  const whole = page.viewportSize() as { width: number; height: number };
  const where = async () => ({
    top: Math.round((await field(page).boundingBox())!.y),
    scrolled: await page.evaluate(() => Math.round(scrollY)),
    focused: await field(page).evaluate((el) => el === document.activeElement),
  });
  const before = await where();
  // A keyboard takes about two fifths of an iPhone's screen.
  const short = { width: whole.width, height: Math.round(whole.height * 0.58) };
  await page.setViewportSize(short);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const up = await where();
  // Nothing jumped, the cursor is where it was, and the whole field is above the keyboard.
  expect(up).toEqual(before);
  const box = (await field(page).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(short.height);
  // Typing goes on, and the stamp's key is in reach.
  await field(page).pressSequentially(" And more.");
  await expect(field(page)).toHaveValue("Half a thought, with the keyboard up. And more.");
  await expect(page.getByRole("button", { name: "stamp" })).toBeInViewport();
  await page.setViewportSize(whole);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  expect(await where()).toEqual(before);
  await field(page).fill("");
});
