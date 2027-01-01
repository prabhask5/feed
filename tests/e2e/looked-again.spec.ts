// What a second pair of eyes found when all of Feed was gone through once more (December 2026):
// other devices that change what is open here, signals that come back, and what is seen in between.
import type pg from "pg";
import type { Locator, Page } from "@playwright/test";
import {
  aBreath,
  back,
  empty,
  emptyJournal,
  field,
  insert,
  inStep,
  isWide,
  marker,
  offline,
  onServer,
  open,
  paper,
  papers,
  press,
  settings,
  settingsPage,
  slip,
  still,
  story,
  toPaper,
  toSettings,
  workerReady,
  write,
} from "../support/app.ts";
import { PASSCODE } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.beforeEach(() => empty(db));
test.afterAll(() => db.end());

const item = (page: Page, words: string) =>
  paper(page).locator("[data-story]").filter({ hasText: words });
async function openStory(page: Page, words: string): Promise<void> {
  await item(page, words).click();
  await expect(story(page)).toBeVisible();
  await still(page);
}
const key = (page: Page, name: string) => story(page).getByRole("button", { name });
const words = (page: Page) => story(page).getByRole("textbox", { name: "The words" });

/** Notes something of the page at every frame, until it is asked what it was. */
const watch = async (page: Page, look: () => string) => {
  await page.evaluate((source) => {
    const read = new Function(`return (${source})()`) as () => string;
    const seen: string[] = [];
    Object.assign(window, { __seen: seen });
    const on = () => {
      const now = read();
      if (seen.at(-1) !== now) seen.push(now);
      requestAnimationFrame(on);
    };
    on();
  }, look.toString());
  return () => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
};

test("a story thrown away on another device says so while it is open, and a correction brings it back", async ({
  page,
}) => {
  const mark = marker();
  const id = await insert(db, `On the way out. ${mark}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await key(page, "Edit").click();
  await db.query("update fd_thoughts set deleted_at = now() where id = $1", [id]);
  await expect(slip(page)).toContainText("Thrown away.", { timeout: 40_000 });
  await expect(slip(page).getByRole("button", { name: "Undo" })).toBeVisible();
  await words(page).fill(`Not on the way out. ${mark}`);
  await key(page, "Print the correction").click();
  await expect(story(page).getByRole("heading")).toContainText("Not on the way out.");
  await inStep(page);
  expect(await onServer(db, mark)).toMatchObject([
    { body: `Not on the way out. ${mark}`, deleted_at: null },
  ]);
});

test("what another device writes while a correction is being written is kept, and it is said", async ({
  page,
}) => {
  const mark = marker();
  const id = await insert(db, `As first written. ${mark}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await key(page, "Edit").click();
  await expect(words(page)).toBeFocused();
  await db.query("update fd_thoughts set body = $2 where id = $1", [id, `From the desk. ${mark}`]);
  // (It has come when the device has it: the page itself says nothing while it is written on.)
  await expect(story(page).locator("dl")).toContainText("Length");
  await expect
    .poll(
      () =>
        page.evaluate(
          (wanted) =>
            new Promise<number>((done) => {
              const asked = indexedDB.open("feed");
              asked.onsuccess = () => {
                const get = asked.result
                  .transaction("thoughts")
                  .objectStore("thoughts")
                  .get(wanted);
                get.onsuccess = () => {
                  asked.result.close();
                  done((get.result as { revision: number }).revision);
                };
              };
            }),
          id,
        ),
      { timeout: 40_000 },
    )
    .toBe(2);
  // Leaving the words as they were changes nothing of the other's. (Not in the breath of a double press.)
  await aBreath(page);
  await key(page, "Print the correction").click();
  await inStep(page);
  expect(await onServer(db, mark)).toMatchObject([{ revision: 2, body: `From the desk. ${mark}` }]);
  await aBreath(page);

  await key(page, "Edit").click();
  await db.query("update fd_thoughts set body = $2 where id = $1", [id, `And again. ${mark}`]);
  await expect.poll(async () => (await onServer(db, mark))[0].revision).toBe(3);
  await words(page).fill(`From here. ${mark}`);
  await key(page, "Print the correction").click();
  await expect(story(page).getByText("Edited on two devices. Both versions are kept.")).toBeVisible(
    { timeout: 40_000 },
  );
  await inStep(page);
  expect(await onServer(db, mark)).toMatchObject([
    { body: `From here. ${mark}`, edit_conflict: true },
  ]);
});

test("with no signal the first version of what was never sent is here, and so is every one after it", async ({
  page,
}) => {
  await open(page);
  await workerReady(page);
  await offline(page, true);
  await field(page).fill("The bakery smels of six.");
  await write(page).getByRole("button", { name: "Print it" }).click();
  await expect(field(page)).toHaveValue("");
  await still(page);
  await toPaper(page);
  await openStory(page, "The bakery");
  const correct = async (body: string) => {
    await key(page, "Edit").click();
    await words(page).fill(body);
    await key(page, "Print the correction").click();
    await expect(story(page).getByRole("heading")).toHaveText(body);
    await still(page);
  };
  await correct("The bakery smells of six.");
  await expect(story(page).getByText(/Corrected at \d/)).toBeVisible();
  await key(page, "See the first version").click();
  const versions = story(page).getByRole("list", { name: "Earlier versions" });
  await expect(versions.getByRole("listitem")).toHaveText([/smels of six/]);
  await correct("The bakery smells of seven.");
  await expect(versions.getByRole("listitem")).toHaveText([/smels of six/, /smells of six/]);
  await offline(page, false);
  await inStep(page);
});

test("a full device says so also where the sign of no signal is", async ({ page }) => {
  await open(page);
  // (An answer to the first sync that comes after the network has gone says that the server is there.)
  await inStep(page);
  await offline(page, true);
  await expect(slip(page)).toContainText("No signal");
  await page.evaluate(() => {
    IDBObjectStore.prototype.add = function () {
      this.transaction.abort();
      throw new DOMException("There is no room.", "QuotaExceededError");
    };
  });
  await field(page).fill("Kept on the page.");
  await write(page).getByRole("button", { name: "Print it" }).click();
  await expect(slip(page).getByText("No room left. It is still on the page.")).toBeVisible();
  await expect(field(page)).toHaveValue("Kept on the page.");
  await offline(page, false);
});

test("what only the server knows is read again when it can be reached again", async ({ page }) => {
  await open(page);
  await toSettings(page);
  await offline(page, true);
  await settings(page).getByRole("button", { name: "API tokens" }).click();
  await expect(settingsPage(page)).toBeVisible();
  const away = settingsPage(page).getByText("it cannot be reached just now");
  await expect(away).toBeVisible();
  await settingsPage(page).locator(".top button").click();
  await expect(settings(page)).toBeVisible();
  await still(page);
  await settings(page).getByRole("button", { name: "Devices" }).click();
  await expect(away).toBeVisible();
  await offline(page, false);
  await expect(
    settingsPage(page).getByRole("list", { name: "Signed-in devices" }).getByText("This one"),
  ).toBeVisible({ timeout: 40_000 });
  await expect(away).toHaveCount(0);
});

test("after signing in there is paper until the page opens, and never the desk under it", async ({
  page,
}) => {
  test.skip(isWide(page), "On a computer the desk is around the sheets");
  await page.addInitScript(() => {
    const on = () => {
      const stage = document.querySelector<HTMLElement>(".stage");
      if (stage && location.pathname === "/") {
        const sheet = stage.querySelector<HTMLElement>(':scope > [data-view="write"]')!;
        const isThere = !sheet.hidden && getComputedStyle(sheet).visibility === "visible";
        const paper = getComputedStyle(sheet).backgroundColor;
        if (!isThere && getComputedStyle(stage).backgroundColor !== paper)
          sessionStorage.setItem("desk", "seen");
      }
      requestAnimationFrame(on);
    };
    on();
  });
  await page.goto("/signin");
  await expect(page.locator(".keys")).not.toHaveAttribute("data-resting");
  await page.keyboard.type(PASSCODE);
  await expect(field(page)).toBeVisible();
  await inStep(page);
  await still(page);
  expect(await page.evaluate(() => sessionStorage.getItem("desk"))).toBeNull();
});

test("night spreads over the page from its switch, and is not there at once", async ({ page }) => {
  await open(page);
  await toSettings(page);
  const seen = await watch(page, () => {
    const over = document.querySelector<HTMLElement>(".over");
    return over ? "spreads" : (document.querySelector<HTMLElement>(".stage")?.dataset.theme ?? "");
  });
  const from = Date.now();
  await settings(page).getByRole("switch", { name: "Night edition" }).click();
  await expect(page.locator(".stage")).toHaveAttribute("data-theme", "night");
  expect(Date.now() - from).toBeGreaterThan(300);
  expect(await seen()).toEqual(["day", "spreads", "night"]);
});

test("the night switch is over as soon as it is pressed", async ({ page }) => {
  await open(page);
  await toSettings(page);
  const night = settings(page).getByRole("switch", { name: "Night edition" });
  await night.click();
  expect(await night.isChecked()).toBe(true);
  expect(await page.locator(".stage").getAttribute("data-theme")).toBe("day");
  await still(page);
});

test("while the headline finds its size the page stays where it is", async ({ page }) => {
  await open(page);
  const seen = await watch(page, () => {
    const sheet = document.querySelector('.stage > [data-view="write"]')!;
    const { x } = sheet.querySelector("[data-print]")!.getBoundingClientRect();
    return `${Math.round(x)}`;
  });
  await field(page).pressSequentially(
    "The man at the bus stop was reading the end of a very long book, on one hand.",
    { delay: 25 },
  );
  await still(page);
  expect(await seen()).toHaveLength(1);
});

test("a letter that is typed as a thought is printed is of the next one", async ({ page }) => {
  await open(page);
  await field(page).fill("Done with this one.");
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.keyboard.type("Now");
  await expect(field(page)).toHaveValue("Now");
  await inStep(page);
  expect(await onServer(db, "Done with")).toMatchObject([{ body: "Done with this one." }]);
});

test("the paper before, of another year, is on one line; a year with little in it has its own words", async ({
  page,
}) => {
  await insert(db, "Before the year was over.", "2023-12-29T10:00:00Z");
  await insert(db, "A new one.", "2024-01-02T10:00:00Z");
  await open(page, "/paper/2024-01-02");
  const under = paper(page).locator(".beneath");
  await expect(under).toContainText("29 December 2023");
  const lines = await under
    .locator("span")
    .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().height));
  expect(Math.max(...lines)).toBeLessThan(30);
  await page.goto("/back/2023");
  await expect(back(page)).toContainText("Too few for a crossword.");
  await expect(back(page)).toContainText("It takes ten thoughts. One in 2023.");
});

test("what is wrong with a file is said under the key that asked for it", async ({ page }) => {
  await open(page);
  await toSettings(page, "Bring in and take out");
  await settingsPage(page)
    .getByLabel("A file to bring in")
    .setInputFiles({ name: "x.zip", mimeType: "application/zip", buffer: Buffer.from("no zip") });
  const said = settingsPage(page).getByText("This is not a zip file.");
  await expect(said).toBeVisible();
  const top = async (at: Locator) => (await at.boundingBox())!.y;
  expect(await top(said)).toBeGreaterThan(
    await top(settingsPage(page).getByText("Choose a file", { exact: true })),
  );
});

test("when a story closes nothing around its words stays behind across them", async ({ page }) => {
  const mark = marker();
  await insert(db, `The bus was late. ${mark}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  // Whatever draws a line does so on something that goes with the words.
  const stays = await story(page)
    .locator("[data-body] *")
    .evaluateAll((all) =>
      all
        .filter((each) => {
          const { borderTopWidth, borderBottomWidth } = getComputedStyle(each);
          return parseFloat(borderTopWidth) + parseFloat(borderBottomWidth) > 0;
        })
        .filter((each) => !each.closest("[data-headline],[data-beside]"))
        .map((each) => each.className),
    );
  expect(stays).toEqual([]);
});

test("the small keys are as large to a finger as the others", async ({ page }) => {
  test.skip(isWide(page), "A finger's");
  await open(page);
  await toPaper(page);
  await press(page, "paper", "Papers", "papers");
  const box = (await papers(page).getByRole("button", { name: "Settings" }).boundingBox())!;
  await page.mouse.click(box.x - 8, box.y + box.height / 2);
  await expect(settings(page)).toBeVisible();
});

// ── And once more ────────────────────────────────────────────────────────────

test("going back while a correction is being written leaves the story as it was", async ({
  page,
}) => {
  const mark = marker();
  await insert(db, `The bus was late. ${mark}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await key(page, "Edit").click();
  await words(page).fill("Something else.");
  await page.goBack();
  await expect(story(page)).toBeHidden();
  await expect(paper(page)).toBeVisible();
  await still(page);
  await openStory(page, mark);
  await expect(words(page)).toHaveCount(0);
  await expect(story(page).getByRole("heading")).toContainText("The bus was late.");
});

/** Two presses at one place, as fast as a finger is. */
async function twice(page: Page, at: Locator): Promise<void> {
  const box = (await at.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.click(x, y);
  await page.waitForTimeout(140);
  await page.mouse.click(x, y, { clickCount: 2 });
}

test("the second press of a double one does nothing to what has taken the place of the first", async ({
  page,
}) => {
  const mark = marker();
  const id = await insert(db, `Pressed twice. ${mark}`, new Date(Date.now() - 60_000));
  await insert(db, `The one that leads. ${mark}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, "Pressed twice.");
  await twice(page, key(page, "Edit"));
  await expect(words(page)).toBeFocused();
  await words(page).fill(`Pressed two times. ${mark}`);
  // What takes its place is another key: "Make it the lead", or "Edit".
  await twice(page, key(page, "Print the correction"));
  await expect(story(page).getByRole("heading")).toContainText("Pressed two times.");
  await still(page);
  await expect(words(page)).toHaveCount(0);
  await inStep(page);
  const { rows } = await db.query("select pinned from fd_thoughts where id = $1", [id]);
  expect(rows).toEqual([{ pinned: false }]);
  // The one that leads has its keys at the same places, and one less.
  await story(page).locator(".top button").click();
  await expect(paper(page)).toBeVisible();
  await still(page);
  await openStory(page, "The one that leads.");
  await twice(page, key(page, "Edit"));
  await expect(words(page)).toBeFocused();
  await words(page).fill(`The one that leads, corrected. ${mark}`);
  await twice(page, key(page, "Print the correction"));
  await expect(story(page).getByRole("heading")).toContainText("corrected.");
  await still(page);
  await expect(words(page)).toHaveCount(0);
  await aBreath(page);
  await twice(page, key(page, "Throw away"));
  await expect(paper(page)).toBeVisible();
  await still(page);
  await expect(paper(page)).toBeVisible();
  await expect(slip(page)).toContainText("Thrown away.");
});

test("what is too long says so in words, where it is seen, and is not spoken of once it is thrown away", async ({
  page,
}) => {
  await open(page);
  await field(page).fill("kettle ".repeat(2900));
  await write(page).getByRole("button", { name: "Print it" }).click();
  await expect(slip(page)).toContainText("A thought was not taken.", { timeout: 40_000 });
  await slip(page).getByRole("button", { name: "Look" }).click();
  await still(page);
  const why = story(page).getByText("It is longer than 20,000 letters.");
  await expect(why).toBeInViewport();
  await key(page, "Throw away").click();
  await expect(paper(page)).toBeVisible();
  await still(page);
  await page.reload();
  await inStep(page);
  await still(page);
  await expect(slip(page)).toBeEmpty();
});

test("the demo has no new edition to speak of the first time it is opened on a device with Feed on it", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "One browser is enough for how workers take over");
  await open(page);
  await workerReady(page);
  await page.goto("/demo");
  await expect
    .poll(
      () =>
        page.evaluate(
          async () =>
            (await navigator.serviceWorker.getRegistration("/demo"))?.active?.state ===
              "activated" &&
            (await navigator.serviceWorker.getRegistration("/demo"))?.scope.endsWith("/demo"),
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
  await page.waitForTimeout(1500);
  await expect(slip(page)).not.toContainText("A new edition is ready.");
});

test("a message is over no key of a story", async ({ page }) => {
  test.skip(!isWide(page), "On a phone it is over all of them");
  await page.setViewportSize({ width: 1440, height: 900 });
  const mark = marker();
  await insert(db, `Not the lead. ${mark}`, new Date(Date.now() - 60_000));
  await insert(db, `The lead. ${mark}`, new Date());
  await open(page);
  await openStory(page, "Not the lead.");
  await page.evaluate(() => dispatchEvent(new Event("offline")));
  await expect(slip(page)).toContainText("No signal.");
  await still(page);
  const said = (await slip(page).locator(".slip").boundingBox())!;
  const keys = (await key(page, "Edit").boundingBox())!;
  expect(said.y + said.height).toBeLessThanOrEqual(keys.y);
});

test("on a computer the way back from the papers leads to the paper", async ({ page }) => {
  test.skip(!isWide(page), "On a phone the blank page is a page of its own");
  await open(page);
  for (const [name, sheet] of [
    ["Papers", papers(page)],
    ["Back page", back(page)],
  ] as const) {
    await paper(page).getByRole("button", { name, exact: true }).click();
    await expect(sheet).toBeVisible();
    await still(page);
    await page.goBack();
    await expect(paper(page)).toBeVisible();
    await expect(sheet).toBeHidden();
    await still(page);
  }
});

test("a second press of the night switch is the other way", async ({ page }) => {
  await open(page);
  await toSettings(page);
  const night = settings(page).getByRole("switch", { name: "Night edition" });
  await night.click();
  await page.waitForTimeout(200);
  await night.click();
  await still(page);
  await expect(page.locator(".stage")).toHaveAttribute("data-theme", "day");
  await expect(night).not.toBeChecked();
  await inStep(page);
  await expect(page.locator(".stage")).toHaveAttribute("data-theme", "day");
});

test("the demo in several tabs is one demo in each: they say nothing to each other", async ({
  context,
}) => {
  test.slow();
  const pages: Page[] = [];
  for (const at of ["/paper", "/papers", "/back", "/settings"]) {
    const page = await context.newPage();
    await page.addInitScript(() => {
      sessionStorage.setItem("fd-demo", "bare");
      sessionStorage.setItem("fd-install-hint", "1");
      Object.assign(window, { __heard: 0 });
      const { addEventListener } = BroadcastChannel.prototype;
      BroadcastChannel.prototype.addEventListener = function (
        this: BroadcastChannel,
        ...how: Parameters<BroadcastChannel["addEventListener"]>
      ) {
        addEventListener.call(this, "message", () => {
          (window as unknown as { __heard: number }).__heard++;
        });
        return addEventListener.apply(this, how);
      } as typeof addEventListener;
    });
    await page.goto(`/demo${at}`);
    await inStep(page);
    pages.push(page);
  }
  const heard = () =>
    Promise.all(
      pages.map((page) => page.evaluate(() => (window as unknown as { __heard: number }).__heard)),
    );
  // (Its own years come in after its first weeks, and it tells itself of them. It was thousands.)
  const before = await heard();
  await pages[0]!.waitForTimeout(3000);
  const after = await heard();
  after.forEach((many, i) => expect(many - before[i]!).toBeLessThan(100));
  // What is written in one is not in the others.
  const names = await pages[0]!.evaluate(async () =>
    (await indexedDB.databases()).map(({ name }) => name).filter((name) => name?.includes("demo")),
  );
  expect(names).toHaveLength(4);
  await Promise.all(pages.map((page) => page.close()));
});

test("a message is over none of the keys that a passcode is chosen with", async ({ page }) => {
  test.skip(isWide(page), "On a computer it is beside them");
  await open(page);
  await toSettings(page, "Passcode");
  await settingsPage(page).getByRole("button", { name: "Change it" }).click();
  await expect(settingsPage(page).locator(".keys")).toBeVisible();
  await still(page);
  await page.evaluate(() => dispatchEvent(new Event("offline")));
  await expect(slip(page)).toContainText("No signal.");
  await still(page);
  const said = (await slip(page).locator(".slip").boundingBox())!;
  const keys = (await settingsPage(page).locator(".keys").boundingBox())!;
  const squares = (await settingsPage(page).locator(".slots").boundingBox())!;
  expect(said.y + said.height).toBeLessThanOrEqual(keys.y);
  expect(said.y).toBeGreaterThanOrEqual(squares.y + squares.height);
});

test("a story says when it was corrected, also where it was not", async ({ page }) => {
  const mark = marker();
  const id = await insert(db, `Once. ${mark}`, new Date());
  await db.query("update fd_thoughts set body = $2 where id = $1", [id, `First. ${mark}`]);
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await expect(story(page).getByText(/^Corrected at \d/)).toBeVisible();
  // The time is of the last correction, wherever that was made.
  await db.query("update fd_thoughts set body = $2 where id = $1", [id, `Again. ${mark}`]);
  await expect(story(page).getByRole("heading")).toContainText("Again.", { timeout: 40_000 });
  await expect(story(page).getByText(/^Corrected at \d/)).toBeVisible();
});

test("what was written late is found, where it was not said", async ({ page }) => {
  await insert(db, "Cannot sleep.", "2024-05-06T23:40:00Z");
  await insert(db, "Good morning.", "2024-05-06T08:00:00Z");
  await open(page, "/papers");
  await papers(page).getByRole("searchbox").fill("is:night");
  await expect(papers(page).getByText("Cannot sleep.")).toBeVisible();
  await expect(papers(page).getByText("Good morning.")).toHaveCount(0);
});

test("what is thrown away is shown by its beginning, and a message goes when it is had back", async ({
  page,
}) => {
  const mark = marker();
  const id = await insert(db, `${mark} ${"kettle ".repeat(2000)}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await key(page, "Throw away").click();
  await expect(slip(page)).toContainText("Thrown away.");
  await inStep(page);
  await db.query("update fd_thoughts set deleted_at = null where id = $1", [id]);
  await expect(slip(page)).toBeEmpty({ timeout: 4000 });
  await db.query("update fd_thoughts set deleted_at = now() where id = $1", [id]);
  await toSettings(page, "Thrown away");
  const line = settingsPage(page).getByRole("listitem");
  await expect(line).toHaveCount(1, { timeout: 40_000 });
  expect((await line.boundingBox())!.height).toBeLessThan(260);
});

test("a story opened by going forward is seen from its beginning", async ({ page }) => {
  const mark = marker();
  await insert(db, `${mark}. ${"The kettle and the bus. ".repeat(160)}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await key(page, "Edit").click();
  await expect(words(page)).toBeFocused();
  await page.goBack();
  await expect(paper(page)).toBeVisible();
  await still(page);
  await page.goForward();
  await expect(story(page)).toBeVisible();
  await still(page);
  expect(
    await story(page)
      .locator("[data-scroll]")
      .evaluate((at) => at.scrollTop),
  ).toBe(0);
});

test("in About each line has its place, and an address that ends in new is not the blank page", async ({
  page,
}) => {
  await open(page, "/settings/about");
  const api = settingsPage(page).getByRole("link", { name: "The API" });
  const [link, about] = [(await api.boundingBox())!, (await api.locator("small").boundingBox())!];
  expect(about.y).toBeGreaterThan(link.y + 20);
  expect(Math.round(about.x)).toBe(Math.round(link.x));
  await page.goto("/settings/passcode/new");
  await expect(page.getByRole("heading", { name: "That page was never printed." })).toBeVisible();
});

const scrolled = (at: Locator) => at.locator("[data-scroll]").evaluate((each) => each.scrollTop);
/** (The address is there before the page has begun to move.) */
const begins = (at: Locator, top: number) => expect.poll(() => scrolled(at)).toBe(top);
const toFoot = (at: Locator) =>
  at.locator("[data-scroll]").evaluate((each) => {
    each.scrollTop = each.scrollHeight;
    return each.scrollTop;
  });

test("a paper is gone to at its head, and gone back to where it was left", async ({ page }) => {
  const long = "The kettle, the bus and the rain on the way. ".repeat(12);
  const [today, before] = [new Date(), new Date(Date.now() - 86_400_000)];
  for (const day of [today, before])
    for (let i = 0; i < 9; i++)
      await insert(db, `Number ${i}. ${long}`, new Date(Number(day) - (9 - i) * 1000));
  await open(page);
  await toPaper(page);
  await expect(paper(page).locator(".lead")).toContainText("Number 8.");
  expect(await toFoot(paper(page))).toBeGreaterThan(100);
  const at = await scrolled(paper(page));

  // The browser goes back to it as it was; a story closes onto it as it was.
  await press(page, "paper", "Papers", "papers");
  await page.goBack();
  await expect(paper(page)).toBeVisible();
  await still(page);
  await begins(paper(page), at);

  // And so it is after another day's, which is on the same sheet.
  await paper(page).locator(".beneath").click();
  await expect(page).toHaveURL(/\/20\d\d-\d\d-\d\d$/);
  await still(page);
  await begins(paper(page), 0);
  await page.goBack();
  await still(page);
  await begins(paper(page), at);

  // By its key it is there from its head: today's, and another day's.
  await press(page, "paper", "Papers", "papers");
  await press(page, "papers", "Today", "paper");
  await still(page);
  await begins(paper(page), 0);
  await toFoot(paper(page));
  await press(page, "paper", "Papers", "papers");
  await papers(page).locator("[data-day]").nth(1).click();
  await expect(paper(page)).toBeVisible();
  await still(page);
  await begins(paper(page), 0);
  // And from its other side.
  await toFoot(paper(page));
  await press(page, "paper", "Back page", "back");
  await press(page, "back", "Front page", "paper");
  await still(page);
  await begins(paper(page), 0);
});

test("after a thought is printed the paper opens on it, however far down it was left", async ({
  page,
}) => {
  test.skip(isWide(page), "on a computer the blank page is beside the paper");
  for (let i = 0; i < 12; i++)
    await insert(db, `Number ${i}. ${"rain ".repeat(60)}`, new Date(Date.now() - (12 - i) * 1000));
  await open(page);
  await toPaper(page);
  await expect(paper(page).locator(".lead")).toContainText("Number 11.");
  expect(await toFoot(paper(page))).toBeGreaterThan(100);
  await press(page, "paper", "Write", "write");
  await field(page).fill("The newest of them.");
  await write(page).getByRole("button", { name: "Print it" }).click();
  await still(page);
  await toPaper(page);
  await still(page);
  await expect(paper(page).locator(".lead")).toContainText("The newest of them.");
  await begins(paper(page), 0);
});

test("a long story that was read half way begins at its beginning the next time", async ({
  page,
}) => {
  const mark = marker();
  await insert(db, `${mark}. ${"The kettle and the bus. ".repeat(160)}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  expect(await toFoot(story(page))).toBeGreaterThan(100);
  await key(page, "Today").click();
  await expect(paper(page)).toBeVisible();
  await still(page);
  await openStory(page, mark);
  await begins(story(page), 0);
});

test("the settings are as they were left when one of their pages closes, and new from the papers", async ({
  page,
}) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 620 });
  await open(page, "/papers");
  const cog = papers(page).getByRole("button", { name: "Settings" });
  await cog.click();
  await expect(settings(page)).toBeVisible();
  await still(page);
  const at = await toFoot(settings(page));
  expect(at).toBeGreaterThan(50);
  await settings(page).getByRole("button", { name: "About" }).click();
  await expect(settingsPage(page)).toBeVisible();
  await still(page);
  await settingsPage(page).getByRole("button", { name: "Settings" }).click();
  await expect(settings(page)).toBeVisible();
  await still(page);
  await begins(settings(page), at);
  await settings(page).getByRole("button", { name: "Papers" }).click();
  await expect(papers(page)).toBeVisible();
  await still(page);
  await cog.click();
  await expect(settings(page)).toBeVisible();
  await still(page);
  await begins(settings(page), 0);
});

test("the second of two thrown away can be had back for as long as the first", async ({ page }) => {
  await insert(db, "The first to go.", new Date(Date.now() - 60_000));
  await insert(db, "The second to go.", new Date());
  await insert(db, "The one that stays.", new Date());
  await open(page);
  await toPaper(page);
  for (const one of ["The first to go.", "The second to go."]) {
    await openStory(page, one);
    await key(page, "Throw away").click();
    await expect(slip(page)).toContainText("Thrown away.");
    await still(page);
    // The first one's time runs out while the second is said.
    await page.waitForTimeout(3000);
  }
  await expect(slip(page)).toContainText("Thrown away.");
  await page.waitForTimeout(1500);
  await slip(page).getByRole("button", { name: "Undo" }).click();
  await expect(item(page, "The second to go.")).toBeVisible();
  await expect(item(page, "The first to go.")).toHaveCount(0);
});

test("a correction that Feed was closed on goes on where it was, and not once it was left", async ({
  page,
}) => {
  const mark = marker();
  const id = await insert(db, `As it was. ${mark}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await key(page, "Edit").click();
  await words(page).fill(`As it is to be. ${mark}`);
  await expect
    .poll(async () => {
      await page.reload();
      await expect(story(page)).toBeVisible();
      return words(page).inputValue({ timeout: 5000 });
    })
    .toBe(`As it is to be. ${mark}`);
  await still(page);
  await key(page, "Print the correction").click();
  await expect(story(page).getByRole("heading")).toContainText("As it is to be.");
  await inStep(page);
  const { rows } = await db.query("select body, edit_conflict from fd_thoughts where id = $1", [
    id,
  ]);
  expect(rows).toEqual([{ body: `As it is to be. ${mark}`, edit_conflict: false }]);

  // What was left as it was is not brought up again.
  await aBreath(page);
  await key(page, "Edit").click();
  await words(page).fill("Something else.");
  await key(page, "Leave it as it was").click();
  await page.reload();
  await expect(story(page).getByRole("heading")).toContainText("As it is to be.");
  await still(page);
  await expect(words(page)).toHaveCount(0);
});

test("a correction that Feed was closed on is kept while another is made", async ({ page }) => {
  const [mark, other] = [marker(), marker()];
  await insert(db, `As it was. ${mark}`, new Date(Date.now() - 60_000));
  await insert(db, `Another. ${other}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await key(page, "Edit").click();
  await words(page).fill(`As it is to be. ${mark}`);
  await open(page);
  await toPaper(page);
  await openStory(page, other);
  await key(page, "Edit").click();
  await words(page).fill(`Another one. ${other}`);
  await key(page, "Print the correction").click();
  await expect(story(page).getByRole("heading")).toContainText("Another one.");
  await aBreath(page);
  await key(page, "Today").click();
  await expect(paper(page)).toBeVisible();
  await still(page);
  await openStory(page, mark);
  await expect(words(page)).toHaveValue(`As it is to be. ${mark}`);
});

test("the story that leads its day is not asked to, wherever it was opened from", async ({
  page,
}) => {
  const mark = marker();
  await insert(db, `The day's only one. ${mark}`, new Date(Date.now() - 5 * 86_400_000));
  await insert(db, "Today's.", new Date());
  await open(page, "/papers");
  await papers(page).getByRole("searchbox").fill(mark);
  await papers(page).getByText("The day's only one.").click();
  await expect(story(page)).toBeVisible();
  await still(page);
  await expect(key(page, "Edit")).toBeVisible();
  await expect(key(page, "Make it the lead")).toHaveCount(0);
  await page.reload();
  await expect(key(page, "Edit")).toBeVisible();
  await expect(key(page, "Make it the lead")).toHaveCount(0);
});

test("what went when the signal was back is as many as waited", async ({ page }) => {
  await insert(db, "To be corrected.", new Date(Date.now() - 60_000));
  await insert(db, "To be thrown away.", new Date(Date.now() - 50_000));
  await insert(db, "The one that stays.", new Date());
  await open(page);
  await toPaper(page);
  await inStep(page);
  await offline(page, true);
  await openStory(page, "To be corrected.");
  await key(page, "Edit").click();
  await words(page).fill("Corrected.");
  await key(page, "Print the correction").click();
  await expect(story(page).getByRole("heading")).toContainText("Corrected.");
  await aBreath(page);
  await key(page, "Today").click();
  await expect(paper(page)).toBeVisible();
  await still(page);
  await openStory(page, "To be thrown away.");
  await key(page, "Throw away").click();
  await expect(page.locator(".no-signal")).toContainText("2 waiting", { timeout: 15_000 });
  await offline(page, false);
  await expect(slip(page)).toContainText("2 sent.", { timeout: 20_000 });
});

test("in the demo Escape folds the sign, and leaves the page as it is", async ({ page }) => {
  await page.goto("/demo/paper");
  await expect(paper(page)).toBeVisible();
  await still(page);
  await paper(page).locator("[data-story]").first().click();
  await expect(story(page)).toBeVisible();
  await still(page);
  await page.locator(".demo-dot").click();
  await expect(page.locator(".demo-slip")).toContainText("Exit");
  await page.keyboard.press("Escape");
  await expect(page.locator(".demo-dot")).toBeVisible();
  await still(page);
  await expect(story(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(story(page)).toBeHidden();
  await expect(paper(page)).toBeVisible();
});

test("on a low page every key of the passcode is in reach", async ({ page }) => {
  const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  for (const [width, height] of [
    [375, 553],
    [320, 470],
    // (A phone that wide and low is on its side, and is asked to be turned.)
    ...(touch
      ? []
      : ([
          [874, 402],
          [667, 375],
        ] as const)),
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/signin");
    const keys = page.locator(".lock-sheet .keys button");
    await expect(keys).toHaveCount(11);
    for (const each of await keys.all()) await expect(each).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".lock-sheet .slots")).toBeInViewport({ ratio: 1 });
  }
});

test("a correction goes from its field to the new words", async ({ page }) => {
  await insert(db, "The old words.", new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, "The old words.");
  await key(page, "Edit").click();
  await words(page).fill("The new words.");
  const seen = await watch(
    page,
    () => document.querySelector('[data-view="story"] h2[data-headline]')?.textContent ?? "field",
  );
  await key(page, "Print the correction").click();
  await expect(story(page).getByRole("heading")).toContainText("The new words.");
  await still(page);
  expect(await seen()).toEqual(["field", "The new words."]);
});

test("Edit leaves a long story where it is", async ({ page }) => {
  const mark = marker();
  await insert(db, `${mark}. ${"The kettle and the bus. ".repeat(160)}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await key(page, "Edit").click();
  await expect(words(page)).toBeFocused();
  await aBreath(page);
  expect(await scrolled(story(page))).toBe(0);
  await expect(key(page, "Leave it as it was")).toBeInViewport();
});

test("a phrase that is found over two lines is marked on each of them", async ({ page }) => {
  await insert(
    db,
    "The shop on the corner where we were has started to sell umbrellas.",
    new Date(),
  );
  await open(page, "/papers");
  await papers(page)
    .getByRole("searchbox")
    .fill('"on the corner where we were has started to sell"');
  const marks = papers(page).locator("mark");
  await expect(marks).toHaveCount(10);
  expect((await marks.allTextContents()).join("")).toBe(
    "on the corner where we were has started to sell",
  );
  for (const each of await marks.all())
    expect(await each.evaluate((at) => at.getClientRects().length)).toBe(1);
  await expect(papers(page).getByRole("status")).toContainText('One story with "on the corner');
});

test("a word is corrected where it is read, in the middle of a long story and at its foot", async ({
  page,
}) => {
  const mark = marker();
  const sentences = Array.from({ length: 160 }, (_, i) => `Sentence ${i} of the kettle.`).join(" ");
  await insert(db, `${mark} ${sentences}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  const scroll = story(page).locator("[data-scroll]");
  for (const far of [0.5, 1]) {
    await scroll.evaluate((each, by) => {
      each.scrollTop = (each.scrollHeight - each.clientHeight) * by;
    }, far);
    /** Which sentence is read a third of the way down the page. */
    const read = await scroll.evaluate((each) => {
      const box = each.getBoundingClientRect();
      const [x, y] = [box.left + 60, box.top + box.height * 0.3];
      const at =
        "caretPositionFromPoint" in document
          ? document.caretPositionFromPoint(x, y)
          : (document as Document).caretRangeFromPoint(x, y);
      const [node, offset] =
        at && "offsetNode" in at
          ? [at.offsetNode, at.offset]
          : [at?.startContainer, at?.startOffset];
      const before = (node?.textContent ?? "").slice(0, offset);
      return Number(/.*Sentence (\d+)/s.exec(before)?.[1]);
    });
    await key(page, "Edit").click();
    await expect(words(page)).toBeFocused();
    await aBreath(page);
    // What is typed is where it can be seen, and the page does not go from under it.
    const before = await scrolled(story(page));
    await page.keyboard.type("umbrella ", { delay: 60 });
    expect(Math.abs((await scrolled(story(page))) - before)).toBeLessThan(60);
    const [value, start] = await words(page).evaluate((each) => {
      const field = each as HTMLTextAreaElement;
      return [field.value, field.selectionStart] as const;
    });
    const typed = value.lastIndexOf("umbrella ");
    expect(start).toBe(typed + "umbrella ".length);
    // (At the foot it is at the end of the words, if that is in sight.)
    const there = Number(/.*Sentence (\d+)/s.exec(value.slice(0, typed))?.[1]);
    if (far < 1) expect(Math.abs(there - read)).toBeLessThan(12);
    else expect(there).toBe(159);
    // And so it is when the field has gone: the words are where they were.
    if (far < 1) await key(page, "Print the correction").click();
    else await key(page, "Leave it as it was").evaluate((each) => (each as HTMLElement).click());
    await expect(words(page)).toHaveCount(0);
    await still(page);
    if (far < 1) {
      const y = await story(page)
        .locator(".story-text")
        .evaluate((each) => {
          const letters = document.createRange();
          letters.setStart(each.firstChild as Node, each.textContent.indexOf("umbrella "));
          return letters.getBoundingClientRect().top;
        });
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(page.viewportSize()!.height - 90);
    }
    await aBreath(page);
  }
});

test("a correction that the server refuses is spoken of while its story is open", async ({
  page,
}) => {
  const mark = marker();
  await insert(db, `Short. ${mark}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await key(page, "Edit").click();
  await words(page).fill(`${mark} ${"long ".repeat(4100)}`);
  await key(page, "Print the correction").click();
  await expect(slip(page)).toContainText("A thought was not taken.");
  await still(page);
  await expect(slip(page)).toContainText("A thought was not taken.");
});

test("a letter typed beside the field of a correction is no shortcut out of it", async ({
  page,
}) => {
  const mark = marker();
  await insert(db, `As it was. ${mark}`, new Date());
  await open(page);
  await toPaper(page);
  await openStory(page, mark);
  await key(page, "Edit").click();
  await words(page).fill(`Begun. ${mark}`);
  await words(page).blur();
  for (const pressed of ["t", "p", "b", "/", "Escape", "ArrowLeft"])
    await page.keyboard.press(pressed);
  await still(page);
  await expect(words(page)).toHaveValue(`Begun. ${mark}`);
  await key(page, "Leave it as it was").click();
  await page.keyboard.press("Escape");
  await expect(paper(page)).toBeVisible();
});

type Held = { asked: string[]; answer: () => void };
test("no wait is silent: what asks the server shows it until it is answered, and asks once", async ({
  page,
}) => {
  await insert(db, "A thought.", new Date());
  await open(page);
  // A server that takes its time, for whatever is changed on it. (In the page: WebKit asks past a
  // route once a service worker has the page.)
  await page.evaluate(() => {
    const [at, fetches] = [window as unknown as Held, window.fetch];
    at.asked = [];
    window.fetch = async (what, how) => {
      const { method, url } = new Request(what, how);
      if (method !== "GET" && /\/api\/v1\/(tokens|devices|connection)/.test(url)) {
        at.asked.push(method);
        await new Promise<void>((done) => (at.answer = done));
      }
      return fetches(what, how);
    };
  });
  const asked = () => page.evaluate(() => (window as unknown as Held).asked);
  const answer = () => page.evaluate(() => (window as unknown as Held).answer());
  const waits = page.locator("[data-waits]");
  await toSettings(page, "API tokens");
  const make = settingsPage(page).getByRole("button", { name: "Make a token" });
  await make.click();
  await expect(make).toHaveAttribute("data-waits", "");
  await expect(make).toHaveAttribute("aria-busy", "true");
  await aBreath(page);
  await make.click();
  expect(await asked()).toEqual(["POST"]);
  await answer();
  await expect(waits).toHaveCount(0);
  const line = settingsPage(page).getByRole("listitem").filter({ hasText: "iPhone app" });
  await expect(line).toHaveCount(1);

  const stop = line.getByRole("button", { name: /^Stop it/ });
  await stop.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stop it" }).click();
  await expect(stop).toHaveAttribute("data-waits", "");
  // The line is struck through, and is there until it is really gone.
  await expect
    .poll(() =>
      line.locator(".called").evaluate((each) => getComputedStyle(each, "::after").content),
    )
    .toBe('""');
  await expect.poll(asked).toEqual(["POST", "DELETE"]);
  await answer();
  await expect(line).toHaveCount(0);
  await expect(waits).toHaveCount(0);

  await settingsPage(page).getByRole("button", { name: "Settings" }).click();
  await settings(page).getByRole("button", { name: "Connection" }).click();
  const test_ = settingsPage(page).getByRole("button", { name: "Test it" });
  await test_.click();
  await expect(test_).toHaveAttribute("data-waits", "");
  await expect.poll(async () => (await asked()).length).toBe(3);
  await answer();
  await expect(settingsPage(page)).toContainText("All of it works.", { timeout: 20_000 });
  await expect(waits).toHaveCount(0);
});

test("a token that cannot be stopped is not struck through any longer", async ({ page }) => {
  await open(page, "/settings/api-tokens");
  await settingsPage(page).getByRole("button", { name: "Make a token" }).click();
  const line = settingsPage(page).getByRole("listitem").filter({ hasText: "iPhone app" }).first();
  await expect(line).toBeVisible();
  await page.evaluate(() => {
    const fetches = window.fetch;
    window.fetch = async (what, how) => {
      const { method, url } = new Request(what, how);
      return method === "DELETE" && url.includes("/api/v1/tokens/")
        ? Response.json({ error: { code: "bad_request", message: "No." } }, { status: 400 })
        : fetches(what, how);
    };
  });
  await line.getByRole("button", { name: /^Stop it/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stop it" }).click();
  await expect(settingsPage(page)).toContainText("The token could not be stopped.");
  await expect(page.locator("[data-waits]")).toHaveCount(0);
  await expect(line).toBeVisible();
  await db.query("delete from fd_api_tokens");
});

test("a paper says so when another device throws away what was printed here", async ({ page }) => {
  await insert(db, "It was here before.", new Date(Date.now() - 60_000));
  await open(page);
  const mark = marker();
  await field(page).fill(`Printed here. ${mark}`);
  await write(page).getByRole("button", { name: "Print it" }).click();
  await still(page);
  await toPaper(page);
  await inStep(page);
  await expect(item(page, mark)).toBeVisible();
  await db.query("update fd_thoughts set deleted_at = now() where body like $1", [`%${mark}`]);
  await expect(slip(page)).toContainText("Changed on another device.", { timeout: 20_000 });
  await expect(item(page, mark)).toBeVisible();
  await slip(page).getByRole("button", { name: "Show" }).click();
  await expect(item(page, mark)).toHaveCount(0);
  await still(page);
});

test("out of sight Feed keeps the phone's day or night: iOS shows it both, for its pictures of it", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page);
  const stage = page.locator(".stage");
  await expect(stage).toHaveAttribute("data-theme", "night");
  const seen = (state: string) =>
    page.evaluate((is) => {
      Object.defineProperty(document, "visibilityState", { value: is, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await seen("hidden");
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(700);
  await expect(stage).toHaveAttribute("data-theme", "night");
  // It is day when it is looked at again: then it is a day edition, from the first moment.
  await seen("visible");
  await expect(stage).toHaveAttribute("data-theme", "day");
});
