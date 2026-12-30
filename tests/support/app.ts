// The app as a test drives it: what is on which sheet, and how it is got about in (spec 23).
import pg from "pg";
import { type APIRequestContext, expect, type Page } from "@playwright/test";
import { ensureSetup, signIn, stack } from "./journal.ts";

export const OWNER = "(select id from auth.users where email = 'owner@feed.local')";

/** The local stack's database, set up and with nothing written in it. */
export async function emptyJournal(
  playwright: {
    request: { newContext: (o: object) => Promise<APIRequestContext> };
  },
  baseURL: string | undefined,
): Promise<pg.Client> {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  const db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  await empty(db);
  return db;
}
/**
 * Takes everything out of the journal as it goes in life: each row that is deleted leaves word of
 * it. Cut off at the root it would still be in what the server keeps in memory for the API.
 */
export const empty = (db: pg.Client) =>
  db.query(
    `delete from fd_thoughts; delete from fd_sketches; delete from fd_places;
     truncate fd_settings, fd_applied_ops`,
  );

/** Puts a thought on the server, as another device's would be. */
export async function insert(
  db: pg.Client,
  body: string,
  at: string | Date,
  more: Record<string, unknown> = {},
): Promise<string> {
  const row: Record<string, unknown> = { body, written_at: at, tz: "UTC", ...more };
  const names = Object.keys(row);
  const { rows } = await db.query(
    `insert into fd_thoughts (id, user_id, ${names.join(", ")})
     values (gen_random_uuid(), ${OWNER}, ${names.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    Object.values(row),
  );
  return rows[0].id as string;
}

export const sheet = (page: Page, name: string) => page.locator(`.stage > [data-view="${name}"]`);
export const write = (page: Page) => sheet(page, "write");
export const paper = (page: Page) => sheet(page, "paper");
export const story = (page: Page) => sheet(page, "story");
export const papers = (page: Page) => sheet(page, "papers");
export const back = (page: Page) => sheet(page, "back");
export const settings = (page: Page) => sheet(page, "settings");
export const settingsPage = (page: Page) => sheet(page, "page");
/** The window that asks before what cannot be undone. */
export const asked = (page: Page) => page.getByRole("alertdialog");
export const field = (page: Page) => page.getByRole("textbox", { name: "Your thought" });
export const slip = (page: Page) => page.locator(".slips");
export const stage = (page: Page) => page.locator(".stage");
/** Whether the blank page stays beside the paper. */
export const isWide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 900;

/** The app has read its store, and the device and the server are in step. */
export async function inStep(page: Page): Promise<void> {
  await expect(stage(page)).toHaveAttribute("data-sync", "done", { timeout: 30_000 });
  await expect(stage(page)).toHaveAttribute("data-unsent", "0", { timeout: 30_000 });
}
/** Nothing is moving, and no copy of a sheet is in the air. */
export async function still(page: Page): Promise<void> {
  await expect(page.locator(".stage > .air > *")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((each) => each.effect?.getComputedTiming().iterations !== Infinity).length,
      ),
    )
    .toBe(0);
}

/** Run in a page before it starts: Feed has been opened in this tab already, and does not open again. */
export const openedAlready = () => {
  try {
    sessionStorage.setItem("fd-opened", "1");
  } catch {
    // (A page of the browser's own, that keeps nothing.)
  }
};

/** Signs a browser in and opens the app at an address, in step with the server. */
export async function open(page: Page, path = "/", name = "A test browser"): Promise<void> {
  await page.addInitScript(openedAlready);
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  await signIn(page, name);
  await page.goto(path);
  await inStep(page);
  await still(page);
}

export async function print(page: Page, words: string): Promise<void> {
  await field(page).fill(words);
  await write(page).getByRole("button", { name: "Print it" }).click();
  await expect(field(page)).toHaveValue("");
}

/** Goes to today's paper from the blank page. Beside it, it is there already. */
export async function toPaper(page: Page): Promise<void> {
  if (!(await paper(page).isVisible()))
    await write(page)
      .getByRole("button", { name: /^Paper/ })
      .click();
  await expect(paper(page)).toBeVisible();
  await still(page);
}
/**
 * As long as whoever presses one key and then another takes at least. Sooner, at the same place, it is the
 * second half of a double press, which is not for what has taken the place of the first (spec 23).
 */
export const aBreath = (page: Page) => page.waitForTimeout(400);
/** Presses a key of the bar of a sheet, and waits for the sheet it leads to. */
/** Presses a key of the demo's sign, which is a dot once the page has been used. */
export async function onSign(page: Page, name: string): Promise<void> {
  const sign = page.getByRole("region", { name: "The demo" });
  await expect(sign).toBeVisible();
  // (Before that it opens by itself.)
  if (await page.evaluate(() => sessionStorage.getItem("fd-demo-dot") !== null))
    await sign.getByRole("button", { name: "Open the sign" }).click();
  await sign.getByRole("button", { name }).click();
}

export async function press(page: Page, from: string, key: string, to: string): Promise<void> {
  await sheet(page, from).locator(".bar").getByRole("button", { name: key, exact: true }).click();
  await expect(sheet(page, to)).toBeVisible();
  await still(page);
}
/** Goes to the settings, or to one of their pages. */
export async function toSettings(page: Page, name?: string): Promise<void> {
  await toPaper(page);
  await press(page, "paper", "Papers", "papers");
  await papers(page).getByRole("button", { name: "Settings" }).click();
  await expect(settings(page)).toBeVisible();
  await still(page);
  if (!name) return;
  await settings(page).getByRole("button", { name }).click();
  await expect(settingsPage(page)).toBeVisible();
  await still(page);
}

/** The stories on the paper, as it lays them out: what leads, what stands in full, and the rest. */
export const laidOut = (page: Page) =>
  paper(page).evaluate((sheet) => {
    const words = (item: Element) =>
      (item.querySelector("[data-headline]") ?? item.firstChild)?.textContent?.trim() ?? "";
    return {
      lead: [...sheet.querySelectorAll(".lead")].map(words),
      columns: [...sheet.querySelectorAll(".column")].map((column) =>
        [...column.querySelectorAll(".item")].map(words),
      ),
      brief: [...sheet.querySelectorAll(".brief")].map(words),
    };
  });
/** Whether there is more on the paper than its page has room for. */
export const scrolls = (page: Page) =>
  paper(page)
    .locator("[data-scroll]")
    .evaluate((at) => at.scrollHeight > at.clientHeight + 1);

/**
 * No signal, for the page and for its workers. (A browser under test tells a worker so a moment
 * late, or not at all: what it asks for is refused as well.)
 */
export async function offline(page: Page, off: boolean): Promise<void> {
  const context = page.context();
  const asked = /\/(rest|realtime)\/v1\/|\/api\/v1\//;
  // Firefox under test does not open a page from its service worker with no network once anything is
  // routed. It has no need of it: there, no network is no network for the workers too.
  if (context.browser()?.browserType().name() === "firefox") return context.setOffline(off);
  if (off) await context.route(asked, (route) => route.abort("internetdisconnected"));
  else await context.unroute(asked);
  await context.setOffline(off);
}

/** Words no other test or run has written. */
export const marker = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
export const onServer = async (db: pg.Client, mark: string) =>
  (
    await db.query(
      "select id, body, revision, pinned, deleted_at, edit_conflict, lat, lng, place_id from fd_thoughts where body like $1 order by written_at, id",
      [`%${mark}%`],
    )
  ).rows;

/** The service worker is in charge, with everything it keeps. */
export const workerReady = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 30_000 },
    )
    .toBe("activated");

/**
 * Spoils what the device has of a day, or mends it: a sheet that reads it breaks. `press` is a key
 * that is pressed the moment it is done, before anything else can have it read again.
 */
export const spoil = (page: Page, day: string, is: "words" | "clock" | false, press?: string) =>
  page.evaluate(
    async ([wanted, spoils, words]) => {
      const opened = await new Promise<IDBDatabase>((done, fail) => {
        const asked = indexedDB.open("feed");
        asked.onsuccess = () => done(asked.result);
        asked.onerror = () => fail(asked.error);
      });
      const at = opened.transaction("thoughts", "readwrite").objectStore("thoughts");
      await new Promise((done) => {
        at.transaction.oncomplete = done;
        const all = at.getAll();
        all.onsuccess = () => {
          for (const each of all.result as {
            page: string;
            body: unknown;
            tz: string;
            was?: { body: unknown; tz: string };
          }[]) {
            if (each.page !== wanted) continue;
            const row = { ...each, ...each.was };
            delete row.was;
            const bad = spoils === "words" ? { body: {} } : { tz: "Nowhere/Here" };
            at.put(spoils ? { ...row, ...bad, was: { body: row.body, tz: row.tz } } : row);
          }
        };
      });
      opened.close();
      if (words)
        [...document.querySelectorAll("button")].find((key) => key.textContent === words)?.click();
    },
    [day, is, press] as const,
  );
