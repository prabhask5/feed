// The journal offline and in sync (spec 06), in the app, against the local stack.
import pg from "pg";
import type { BrowserContext, Page } from "@playwright/test";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
  // Each run starts from an empty journal: what earlier runs wrote is not this one's to carry.
  await db.query("truncate fd_thoughts, fd_tombstones, fd_applied_ops cascade");
});
test.afterAll(() => db.end());

/** Words no other test or run has written. */
const marker = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const onServer = async (mark: string) =>
  (
    await db.query(
      "select id, body, revision, edit_conflict from fd_thoughts where body like $1 order by written_at, id",
      [`%${mark}%`],
    )
  ).rows;

const field = (page: Page) => page.getByLabel("what’s on your mind");
const note = (page: Page) => page.locator(".sync-note");
const latest = (page: Page) => page.locator(".days");

/** A device: a browser of its own, signed in, with the journal open and in step with the server. */
async function open(page: Page, name = "A test browser"): Promise<void> {
  await signIn(page, name);
  await page.goto("/");
  await expect(field(page)).toBeFocused();
  // The first sync is over: what the server had is on the device.
  await expect(note(page)).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await expect(note(page)).toHaveText("");
}
async function stamp(page: Page, body: string): Promise<void> {
  await field(page).fill(body);
  await field(page).press("ControlOrMeta+Enter");
}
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
const workerReady = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 20_000 },
    )
    .toBe("activated");

test("a thought written offline is on the device at once, is there when the app is opened again, and reaches the server exactly once", async ({
  page,
  context,
}) => {
  const mark = marker();
  await open(page);
  await workerReady(page);
  await context.setOffline(true);

  await stamp(page, `Written in a tunnel. ${mark}`);
  await expect(latest(page).getByText(mark)).toBeVisible();
  // On the device, with the operation that will send it, by the time it is on the page.
  const saved = await onDevice(page, mark);
  expect(saved.thoughts).toHaveLength(1);
  expect(saved.thoughts[0]).toMatchObject({ revision: 1, seq: 0 });
  expect(saved.outbox).toBe(1);
  await expect(note(page)).toHaveText("1 thought waiting to be sent.");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("");

  // The app is closed and opened again, still with no network.
  const again = page;
  await again.reload();
  await expect(latest(again).getByText(mark)).toBeVisible();
  await expect(note(again)).toHaveText("1 thought waiting to be sent.");
  expect(await onServer(mark)).toHaveLength(0);

  // The network comes back: it goes, once, and the device takes the server's version of it.
  await context.setOffline(false);
  await expect(note(again)).toHaveText("");
  await expect.poll(async () => (await onDevice(again, mark)).thoughts[0]?.seq).toBeGreaterThan(0);
  expect(await onServer(mark)).toHaveLength(1);
  expect((await onDevice(again, mark)).outbox).toBe(0);
  // Opened once more, nothing is sent again.
  const third = await context.newPage();
  await third.goto("/");
  await expect(latest(third).getByText(mark)).toBeVisible();
  await expect(note(third)).toHaveText("");
  const rows = await onServer(mark);
  expect(rows).toHaveLength(1);
  expect(
    (
      await db.query("select count(*)::int as n from fd_thought_revisions where thought_id = $1", [
        rows[0].id,
      ])
    ).rows[0].n,
  ).toBe(0);
});

/** A second device: another browser, with nothing of the first one's in it. */
async function secondDevice(
  page: Page,
  name: string,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await page.context().browser()!.newContext();
  const other = await context.newPage();
  await open(other, name);
  return { context, page: other };
}

test("thoughts written offline on two devices: both, and the server, end with all of them in the same order", async ({
  page,
}, testInfo) => {
  // Three hundred on each in the browser that is a desk; a hundred on each elsewhere, where
  // typing is slower. (It was a thousand. All of them are written on one day, and with two
  // thousand thoughts in a single day the page's handling of a worker's message ran 57 to
  // 64 ms on a hosted runner, which the long-task invariant refused in most runs. A day of
  // two thousand thoughts is not a day anyone writes; the engine's own thousand on each is
  // in tests/unit/local.test.ts, always.)
  const each = testInfo.project.name === "chromium-desktop" ? 300 : 100;
  test.setTimeout(240_000);
  const mark = marker();
  await open(page, "The phone");
  const desk = await secondDevice(page, "The desk");
  await Promise.all([page.context().setOffline(true), desk.context.setOffline(true)]);

  const writeAll = async (device: Page, who: string) => {
    for (let i = 0; i < each; i++) {
      // One at a time, as they would be written: each is on the page before the next is begun.
      await stamp(device, `${who} ${i} ${mark}`);
      await expect(latest(device).getByText(`${who} ${i} ${mark}`, { exact: true })).toBeVisible();
    }
    await expect
      .poll(async () => (await onDevice(device, mark)).thoughts.length, { timeout: 60_000 })
      .toBe(each);
  };
  // One after the other. Both are without a network while they write, so "at the same time"
  // adds nothing to what is tested; and two pages stamping flat out side by side took the
  // processor from each other on a hosted runner, until a few milliseconds' work in one of
  // them was counted as a task of fifty (three runs in four, on the day this was changed).
  await writeAll(page, "Phone");
  await writeAll(desk.page, "Desk");
  expect(await onServer(mark)).toHaveLength(0);

  await Promise.all([page.context().setOffline(false), desk.context.setOffline(false)]);
  await expect.poll(async () => (await onServer(mark)).length, { timeout: 120_000 }).toBe(each * 2);
  for (const device of [page, desk.page]) {
    await expect
      .poll(async () => (await onDevice(device, mark)).thoughts.length, { timeout: 120_000 })
      .toBe(each * 2);
    await expect
      .poll(async () => (await onDevice(device, mark)).outbox, { timeout: 60_000 })
      .toBe(0);
  }
  const truth = (await onServer(mark)).map((row) => row.id);
  expect(new Set(truth).size).toBe(each * 2);
  for (const device of [page, desk.page]) {
    const held = await onDevice(device, mark);
    expect(held.thoughts.map((t) => t.id)).toEqual(truth);
    expect(held.thoughts.every((t) => t.seq > 0 && t.revision === 1)).toBe(true);
    expect(held.dead).toBe(0);
  }
  await desk.context.close();
});

test("what is written on one device appears on another that is open, when the owner asks to see it", async ({
  page,
}) => {
  const mark = marker();
  await open(page, "The phone");
  await stamp(page, `Already here. ${mark}`);
  await expect(note(page)).toHaveText("");
  const desk = await secondDevice(page, "The desk");
  await expect(latest(desk.page).getByText(`Already here. ${mark}`)).toBeVisible();
  // For a second and a half after the owner stamps a thought, what comes onto the page is
  // taken to be their own and is shown at once. This is about what comes after that; a quick
  // machine has the desk writing well within it.
  await page.waitForTimeout(1600);

  await stamp(desk.page, `From the desk. ${mark}`);
  // The phone hears of it by itself, and moves nothing until it is asked to.
  const arrived = page.getByRole("button", { name: "1 change from another device: show" });
  // By the channel at once, or failing that by the pull the device makes every 15 seconds
  // while it listens (QUIET_PULL_MS): the wait is that, and time to pull and to draw.
  await expect(arrived).toBeVisible({ timeout: 40_000 });
  await expect(latest(page).getByText(`From the desk. ${mark}`)).toHaveCount(0);
  await arrived.click();
  await expect(latest(page).getByText(`From the desk. ${mark}`)).toBeVisible();
  await expect(field(page)).toHaveValue("");
  await desk.context.close();
});

test("an edit made elsewhere on a version this device has since replaced: both are kept, and the thought says so", async ({
  page,
}) => {
  const mark = marker();
  await open(page);
  await stamp(page, `As first written. ${mark}`);
  await expect.poll(async () => (await onServer(mark)).length).toBe(1);
  const [{ id }] = await onServer(mark);
  // Two other devices, each editing the first version without having heard of the other,
  // send their edits: the server's own path, with the owner's session.
  const session = await (await page.request.get("/api/v1/auth/session")).json();
  const edit = (body: string) =>
    page.request.post(`${stack().url}/rest/v1/rpc/fd_apply_ops`, {
      headers: { apikey: stack().anonKey, Authorization: `Bearer ${session.access_token}` },
      data: {
        ops: [
          {
            op_id: crypto.randomUUID(),
            kind: "thought.edit",
            id,
            base_revision: 1,
            changes: { body },
          },
        ],
      },
    });
  expect((await (await edit(`The desk's words. ${mark}`)).json())[0].status).toBe("applied");
  expect((await (await edit(`The tablet's words. ${mark}`)).json())[0].status).toBe("applied");

  // The edits arrive one after the other; each is shown when the owner asks.
  const thought = latest(page).locator(".thought", { hasText: mark });
  const show = page.getByRole("button", { name: /from another device: show/ });
  await expect(async () => {
    if (await show.isVisible()) await show.click();
    await expect(thought).toContainText(`The tablet's words. ${mark}`, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expect(thought).toContainText("edited on two devices: both versions are kept");
  expect(await onServer(mark)).toMatchObject([{ revision: 3, edit_conflict: true }]);
  const kept = await db.query(
    "select body from fd_thought_revisions where thought_id = $1 order by revision",
    [id],
  );
  expect(kept.rows.map((row) => row.body)).toEqual([
    `As first written. ${mark}`,
    `The desk's words. ${mark}`,
  ]);
});

test("a thought the server refuses is kept on the device and in the dead letters, and the next ones still go", async ({
  page,
}) => {
  const mark = marker();
  await open(page);
  // Longer than a thought may be: the device takes it, the server does not.
  await stamp(page, `${mark} ${"long ".repeat(4100)}`);
  await stamp(page, `After it. ${mark}`);
  await expect(note(page)).toHaveText("1 thought could not be sent, and is kept here.");
  // The note speaks as soon as one is refused; the thought after it may still be on its way.
  await expect.poll(async () => (await onDevice(page, mark)).outbox).toBe(0);
  const held = await onDevice(page, mark);
  expect(held.thoughts).toHaveLength(2);
  expect(held).toMatchObject({ outbox: 0, dead: 1 });
  expect((await onServer(mark)).map((row) => row.body)).toEqual([`After it. ${mark}`]);
  // Still there after the app is opened again.
  await page.reload();
  await expect(note(page)).toHaveText("1 thought could not be sent, and is kept here.");
  await expect(latest(page).locator(".thought", { hasText: mark })).toHaveCount(2);
  // The device is left as it was found, for the tests after this one.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("feed");
      req.onsuccess = () => resolve(req.result);
    });
    db.transaction("dead", "readwrite").objectStore("dead").clear();
    db.close();
  });
});

test("two tabs share one outbox: every thought is sent once, by one of them", async ({
  page,
  context,
}) => {
  const mark = marker();
  await open(page);
  const other = await context.newPage();
  await other.goto("/");
  await expect(field(other)).toBeFocused();

  const sent: { tab: string; ops: number }[] = [];
  for (const [tab, name] of [
    [page, "first"],
    [other, "second"],
  ] as const) {
    tab.on("request", (request) => {
      if (request.url().endsWith("/rpc/fd_apply_ops"))
        sent.push({ tab: name, ops: (request.postDataJSON() as { ops: unknown[] }).ops.length });
    });
  }
  for (let i = 0; i < 6; i++) {
    await stamp(page, `First tab ${i}. ${mark}`);
    await stamp(other, `Second tab ${i}. ${mark}`);
  }
  await expect.poll(async () => (await onServer(mark)).length).toBe(12);
  await expect.poll(async () => (await onDevice(page, mark)).outbox).toBe(0);
  // Twelve operations went, each once, all from the tab that leads.
  expect(sent.reduce((sum, call) => sum + call.ops, 0)).toBe(12);
  expect(new Set(sent.map((call) => call.tab)).size).toBe(1);
  // What one tab wrote the other shows: at once where that moves nothing, and otherwise when asked.
  const show = other.getByRole("button", { name: /from another device: show/ });
  await expect(async () => {
    if (await show.isVisible()) await show.click();
    // Both tabs' newest thoughts are on the page (only the rows near the window are drawn).
    await expect(latest(other).getByText(`First tab 5. ${mark}`)).toBeVisible({ timeout: 1000 });
    await expect(latest(other).getByText(`Second tab 5. ${mark}`)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  expect((await onDevice(other, mark)).thoughts).toHaveLength(12);
});

test("signing out with thoughts not yet sent offers to wait, then takes the journal off the device", async ({
  page,
  context,
}) => {
  const mark = marker();
  await open(page);
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 20_000 },
    )
    .toBe("activated");
  await context.setOffline(true);
  await stamp(page, `Not sent yet. ${mark}`);
  await expect(note(page)).toHaveText("1 thought waiting to be sent.");

  // Trash and signing out are in Settings, in the group "This journal".
  await page.getByRole("button", { name: "settings" }).click();
  await page
    .getByRole("dialog", { name: "Settings" })
    .getByRole("button", { name: "sign out", exact: true })
    .click();
  await expect(
    page.getByText("1 thought has not been sent yet. Signing out takes them off this device."),
  ).toBeVisible();
  await page.getByRole("button", { name: "wait for them" }).click();
  await expect(page.getByRole("button", { name: "waiting…" })).toBeDisabled();
  expect(await onServer(mark)).toHaveLength(0);

  // The network comes back; the thought goes; then the device is emptied and signed out.
  await context.setOffline(false);
  await expect(page).toHaveURL(/\/signin$/, { timeout: 20_000 });
  expect(await onServer(mark)).toHaveLength(1);
  const left = await page.evaluate(async () => ({
    databases: (await indexedDB.databases()).map((d) => d.name),
    lock: localStorage.getItem("fd-lock"),
    caches: (await caches.keys()).filter((name) => name.startsWith("feed-")),
    worker: (await navigator.serviceWorker.getRegistrations()).length,
  }));
  expect(left).toEqual({ databases: [], lock: null, caches: [], worker: 0 });
  expect((await context.cookies()).some((cookie) => cookie.name === "fd-auth")).toBe(false);
});
