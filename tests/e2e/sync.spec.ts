// The journal offline and in sync (spec 06), in the app, against the local stack: nothing is lost,
// nothing is sent twice, and every device ends with the same.
import type pg from "pg";
import type { BrowserContext, Page } from "@playwright/test";
import {
  empty,
  emptyJournal,
  inStep,
  marker,
  offline,
  onServer,
  open,
  OWNER,
  paper,
  print,
  stage,
  toPaper,
  workerReady,
} from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.afterAll(() => db.end());

/**
 * What the device's own store holds, read straight from IndexedDB. Read in a worker: two
 * thousand rows read on the page itself would be a long task of the test's own making.
 */
const onDevice = (page: Page, mark: string) =>
  page.evaluate(async (wanted) => {
    const read = async (marked: string) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("feed");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const all = <T>(store: string) =>
        new Promise<T[]>((resolve) => {
          const req = db.transaction(store).objectStore(store).getAll();
          req.onsuccess = () => resolve(req.result as T[]);
        });
      type Row = {
        id: string;
        body: string;
        written_at: string;
        revision: number;
        seq: number;
        edit_conflict: boolean;
      };
      const thoughts = (await all<Row>("thoughts"))
        .filter((t) => t.body.includes(marked))
        .sort((a, b) => (a.written_at + a.id < b.written_at + b.id ? -1 : 1))
        .map(({ id, revision, seq, edit_conflict }) => ({ id, revision, seq, edit_conflict }));
      const result = {
        thoughts,
        outbox: (await all("outbox")).length,
        dead: (await all("dead")).length,
      };
      db.close();
      return result;
    };
    const source = `(${read.toString()})(${JSON.stringify(wanted)}).then((result) => postMessage(result))`;
    const worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
    type Held = {
      thoughts: { id: string; revision: number; seq: number; edit_conflict: boolean }[];
      outbox: number;
      dead: number;
    };
    const held = await new Promise<Held>((resolve) =>
      worker.addEventListener("message", (event) => resolve(event.data as Held)),
    );
    worker.terminate();
    return held;
  }, mark);

/** A second device: another browser, with nothing of the first one's in it. */
async function secondDevice(
  page: Page,
  name: string,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await page.context().browser()!.newContext();
  const other = await context.newPage();
  await open(other, "/", name);
  return { context, page: other };
}

test("a thought written with no signal is on the device at once, survives the app being closed, and reaches the server once", async ({
  page,
}) => {
  const mark = marker();
  await open(page);
  await workerReady(page);
  await offline(page, true);
  await print(page, `Written in a tunnel. ${mark}`);
  // On the device, with the operation that will send it.
  await expect.poll(async () => (await onDevice(page, mark)).thoughts.length).toBe(1);
  expect(await onDevice(page, mark)).toMatchObject({
    thoughts: [{ revision: 1, seq: 0 }],
    outbox: 1,
  });
  await page.reload();
  await expect(stage(page)).toHaveAttribute("data-unsent", "1");
  await toPaper(page);
  await expect(paper(page).locator(".lead")).toContainText(mark);
  expect(await onServer(db, mark)).toHaveLength(0);

  await offline(page, false);
  await inStep(page);
  await expect.poll(async () => (await onDevice(page, mark)).thoughts[0]?.seq).toBeGreaterThan(0);
  expect(await onServer(db, mark)).toHaveLength(1);
  // Opened once more, nothing is sent again.
  const third = await page.context().newPage();
  await third.goto("/");
  await inStep(third);
  expect(await onServer(db, mark)).toMatchObject([{ revision: 1 }]);
});

test("thoughts written with no signal on two devices: both, and the server, end with all of them in the same order", async ({
  page,
}, testInfo) => {
  const each = testInfo.project.name === "chromium-desktop" ? 100 : 30;
  test.setTimeout(240_000);
  const mark = marker();
  await open(page, "/", "The phone");
  const desk = await secondDevice(page, "The desk");
  for (const device of [page, desk.page]) await offline(device, true);
  // One device after the other: two pages printing flat out side by side take the processor from
  // each other on a small machine, and neither has a network to be at the same time on.
  for (const [device, who] of [
    [page, "Phone"],
    [desk.page, "Desk"],
  ] as const) {
    for (let i = 0; i < each; i++) await print(device, `${who} ${i} ${mark}`);
    await expect
      .poll(async () => (await onDevice(device, mark)).thoughts.length, { timeout: 60_000 })
      .toBe(each);
  }
  expect(await onServer(db, mark)).toHaveLength(0);

  for (const device of [page, desk.page]) await offline(device, false);
  await expect
    .poll(async () => (await onServer(db, mark)).length, { timeout: 120_000 })
    .toBe(each * 2);
  const truth = (await onServer(db, mark)).map((row) => row.id);
  expect(new Set(truth).size).toBe(each * 2);
  for (const device of [page, desk.page]) {
    await expect
      .poll(async () => (await onDevice(device, mark)).thoughts.map((t) => t.id), {
        timeout: 120_000,
      })
      .toEqual(truth);
    await expect.poll(async () => (await onDevice(device, mark)).outbox).toBe(0);
    const held = await onDevice(device, mark);
    expect(held.thoughts.every((t) => t.seq > 0 && t.revision === 1)).toBe(true);
    expect(held.dead).toBe(0);
  }
  await desk.context.close();
});

test("a signal that comes back while Feed is only just starting is not missed", async ({
  page,
}) => {
  const mark = marker();
  await open(page);
  await workerReady(page);
  await offline(page, true);
  await print(page, `Just before the tunnel ended. ${mark}`);
  await expect.poll(async () => (await onDevice(page, mark)).thoughts.length).toBe(1);
  await page.reload();
  // The worker is made some time after the page: the word that there is a signal comes in between.
  await page.waitForEvent("worker", (worker) => worker.url().includes("sync"));
  await offline(page, false);
  await inStep(page);
  expect(await onServer(db, mark)).toHaveLength(1);
});

test("two windows share one outbox: every thought is sent once, by one of them", async ({
  page,
  context,
}) => {
  const mark = marker();
  await open(page);
  const other = await context.newPage();
  await other.goto("/");
  await inStep(other);
  const sent: { window: string; ops: number }[] = [];
  for (const [each, window] of [
    [page, "first"],
    [other, "second"],
  ] as const)
    each.on("request", (request) => {
      if (request.url().endsWith("/rpc/fd_apply_ops"))
        sent.push({ window, ops: (request.postDataJSON() as { ops: unknown[] }).ops.length });
    });
  for (let i = 0; i < 6; i++) {
    await print(page, `First window ${i}. ${mark}`);
    await print(other, `Second window ${i}. ${mark}`);
  }
  await expect.poll(async () => (await onServer(db, mark)).length).toBe(12);
  await expect.poll(async () => (await onDevice(page, mark)).outbox).toBe(0);
  expect(sent.reduce((sum, call) => sum + call.ops, 0)).toBe(12);
  expect(new Set(sent.map((call) => call.window)).size).toBe(1);
  expect((await onDevice(other, mark)).thoughts).toHaveLength(12);
});

test("a window that is closed or hidden does not make the others deaf", async ({
  page,
  context,
}) => {
  const theme = () => page.locator("html").getAttribute("data-theme");
  await open(page);
  await inStep(page);
  const second = await context.newPage();
  await open(second);
  await inStep(second);
  await second.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  // Changed on another device: the one that is looked at has it.
  await db.query(`insert into fd_settings (user_id, theme) values (${OWNER}, 'night')
                  on conflict (user_id) do update set theme = 'night'`);
  await expect.poll(theme, { timeout: 40_000 }).toBe("night");
  await second.close();
  await db.query("update fd_settings set theme = 'day'");
  await expect.poll(theme, { timeout: 40_000 }).toBe("day");
  await db.query("truncate fd_settings");
});

test("the first time on a device its papers are brought in, with a page to write on all the while", async ({
  page,
}) => {
  await empty(db);
  await db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz)
     select gen_random_uuid(), (select id from auth.users where email = 'owner@feed.local'), 'Number ' || n, now() - n * interval '5 hours', 'UTC'
     from generate_series(1, 3000) n`,
  );
  // Each page of it takes a while to come.
  await page.route(/fd_pull_initial/, async (route) => {
    await new Promise((done) => setTimeout(done, 700));
    await route.continue();
  });
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  const { signIn } = await import("../support/journal.ts");
  await signIn(page);
  await page.goto("/");
  const first = page.locator('.stage > [data-view="first"]');
  await expect(first).toBeVisible({ timeout: 20_000 });
  await expect(first.getByRole("status")).toContainText("of 3,000");
  await first.getByRole("button", { name: "Write" }).click();
  await print(page, "Written while the rest came in.");
  await inStep(page);
  await toPaper(page);
  await expect(paper(page).locator(".lead")).toContainText("Written while the rest came in.");
  await expect.poll(async () => (await onDevice(page, "Number")).thoughts.length).toBe(3000);
  await expect(first).toHaveCount(0);
  await empty(db);
});

test("with no papers to bring in, the first time ends on the page to write on", async ({
  page,
}) => {
  await empty(db);
  await page.route(/fd_pull_initial/, async (route) => {
    await new Promise((done) => setTimeout(done, 5000));
    await route.continue();
  });
  await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
  const { signIn } = await import("../support/journal.ts");
  await signIn(page);
  await page.goto("/");
  const first = page.locator('.stage > [data-view="first"]');
  // (The sheet comes as something changes on the device meanwhile: after setting up, what was chosen there.)
  await expect
    .poll(
      () =>
        page
          .evaluate(() => new BroadcastChannel("feed-store").postMessage(null))
          .then(() => first.count()),
      { intervals: [200] },
    )
    .toBe(1);
  await expect(first).toBeVisible();
  const steps = await page.evaluate(() => history.length);
  await expect(first).toHaveCount(0, { timeout: 20_000 });
  await print(page, "The first of all.");
  expect(await page.evaluate(() => history.length)).toBe(steps);
  await empty(db);
});

test("papers that have all come while their page is still sliding in leave it for the paper", async ({
  page,
}) => {
  await empty(db);
  await db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz)
     select gen_random_uuid(), (select id from auth.users where email = 'owner@feed.local'), 'Number ' || n, now() - n * interval '5 hours', 'UTC'
     from generate_series(1, 3000) n`,
  );
  // The page of the first time is there: from then on nothing keeps the rest back.
  let isThere = false;
  await page.exposeFunction("__there", () => (isThere = true));
  await page.addInitScript(() => {
    localStorage.setItem("fd-install-hint", "1");
    new MutationObserver((_, watching) => {
      if (!document.querySelector('[data-view="first"]')) return;
      watching.disconnect();
      (window as unknown as { __there: () => void }).__there();
    }).observe(document, { childList: true, subtree: true });
  });
  let pages = 0;
  await page.route(/fd_pull_initial/, async (route) => {
    pages++;
    for (let i = 0; i < 400 && pages > 1 && !isThere; i++)
      await new Promise((done) => setTimeout(done, 5));
    await route.continue();
  });
  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  const { signIn } = await import("../support/journal.ts");
  await signIn(page);
  await page.goto("/");
  await expect.poll(() => isThere, { timeout: 20_000 }).toBe(true);
  await inStep(page);
  await expect(page.locator('.stage > [data-view="first"]')).toHaveCount(0);
  await expect(paper(page)).toBeVisible();
  expect(errors).toEqual([]);
  await empty(db);
});

test("a page that is left lets go of the journal, for the one that comes after it", async ({
  page,
}) => {
  await open(page);
  await inStep(page);
  const leads = () =>
    page.evaluate(async () => {
      const { held = [] } = await navigator.locks.query();
      return held.filter((each) => each.name === "feed-sync").length;
    });
  await expect.poll(leads).toBe(1);
  // (Safari then freezes it as it is, and no other browser does.)
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")));
  await expect.poll(leads).toBe(0);
});
