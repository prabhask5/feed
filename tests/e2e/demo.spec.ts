// Demo mode (spec 18): the whole app on invented things, under `/demo`. The promise under test is
// absolute: nothing of the owner's is read or changed from it, on their device or on their server.
import { readFileSync } from "node:fs";
import type pg from "pg";
import type { Page } from "@playwright/test";
import { unzip } from "@feed/shared/archive/zip";
import {
  empty,
  emptyJournal,
  field,
  insert,
  inStep,
  isWide,
  open,
  paper,
  papers,
  print,
  settings,
  settingsPage,
  sheet,
  still,
  toSettings,
  workerReady,
  write,
  onSign,
} from "../support/app.ts";
import { fromRoot } from "../support/paths.ts";
import { expect, test } from "./support/fixtures.ts";

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  db = await emptyJournal(playwright, baseURL);
});
test.beforeEach(() => empty(db));
test.afterAll(() => db.end());

const SECRET = "Only the owner may read this one.";
const demoSlip = (page: Page) => page.getByRole("region", { name: "The demo" });
const address = (page: Page) => new URL(page.url()).pathname;
async function openDemo(page: Page): Promise<void> {
  await page.goto("/demo");
  await expect(demoSlip(page)).toBeVisible();
  await inStep(page);
  await still(page);
}
/** What a page asks this server or any other for that is not under `/demo`. */
function outside(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!/^(data|blob):$/.test(url.protocol) && !/^\/demo(\/|$)/.test(url.pathname))
      asked.push(`${request.method()} ${url.href}`);
  });
  return asked;
}

test("a visitor has the whole app, and asks for nothing but what is under /demo", async ({
  page,
}) => {
  const asked = outside(page);
  await openDemo(page);
  await still(page);
  await expect(page).toHaveTitle("Feed demo");
  // The page's own title may come after the demo's.
  await page.evaluate(() => (document.title = "Feed"));
  await expect(page).toHaveTitle("Feed demo");
  await print(page, "Tried the demo.");
  await toSettings(page, "Devices");
  expect(address(page)).toBe("/demo/settings/devices");
  await expect(settingsPage(page).getByText("Kitchen iPad")).toBeVisible();
  await page.goBack();
  await expect(settings(page)).toBeVisible();
  await still(page);
  // What was written stays in step with the demo's own server.
  await expect(page.locator(".stage").first()).toHaveAttribute("data-unsent", "0");
  // Another address of the app is the same one of the demo, for as long as it is on in this tab.
  expect(asked, "asked for outside /demo").toEqual([]);
  await page.goto("/papers");
  await page.waitForURL("**/demo/papers");
  await expect(papers(page).locator(".tile").first()).toBeVisible();
  // Left, there is only the way in.
  await onSign(page, "Exit");
  await page.waitForURL("**/signin");
  // A tab says the app's name, and never which page it is on.
  await expect(page).toHaveTitle("Feed");
  await page.goto("/papers");
  await expect(page).toHaveURL(/\/signin\?next=/);
});

test("on the owner's own device the demo shows and touches nothing of theirs", async ({
  page,
  context,
}) => {
  test.slow();
  await insert(db, SECRET, new Date());
  await open(page);
  await toSettings(page);
  await settings(page).getByRole("button", { name: "Open the demo" }).click();
  await page.waitForURL("**/demo");
  await expect(demoSlip(page)).toBeVisible();
  await inStep(page);
  const asked = outside(page);
  await still(page);
  await print(page, "Written in the demo.");
  await toSettings(page);
  await expect(page.getByText(SECRET)).toHaveCount(0);

  // The device's own settings are the demo's own.
  // (The way in is there as it is in the journal, and shows what there is of the demo.)
  await settings(page).getByRole("button", { name: "Open the demo" }).click();
  await expect(demoSlip(page).getByRole("button", { name: "Exit" })).toBeVisible();
  const night = settings(page).getByRole("switch", { name: "Night edition" });
  await night.click();
  await expect(night).toBeChecked();
  await still(page);

  // Taking out takes the demo's thoughts out, and bringing in brings into the demo.
  await settings(page).getByRole("button", { name: "Bring in and take out" }).click();
  const page_ = settingsPage(page);
  await page_.getByRole("button", { name: "Export everything" }).click();
  const link = page_.getByRole("link", { name: /^Save feed-/ });
  await expect(link).toBeVisible({ timeout: 60_000 });
  const [file] = await Promise.all([page.waitForEvent("download"), link.click()]);
  const zip = readFileSync((await file.path()) as string);
  expect(unzipped(zip)).toContain("Written in the demo.");
  expect(unzipped(zip)).not.toContain(SECRET);
  await page_
    .getByLabel("A file to bring in")
    .setInputFiles(fromRoot("tests/fixtures/import/rows.csv"));
  await page_.getByRole("button", { name: "Bring them in" }).click();
  await expect(page_.getByText("2 thoughts brought in")).toBeVisible();
  expect(asked, "asked for outside /demo").toEqual([]);

  // Feed opened anew is the journal, whatever this tab is.
  const other = await context.newPage();
  await other.goto("/paper");
  await expect(other.locator(".demo-slip")).toHaveCount(0);
  await expect(paper(other).getByText(SECRET)).toBeVisible();
  await other.close();

  await onSign(page, "Exit");
  await page.waitForURL((url) => url.pathname === "/");
  await inStep(page);
  await page.goto("/paper");
  await expect(paper(page).locator("[data-story]")).toHaveCount(1);
  await expect(paper(page).getByText(SECRET)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("fd-theme"))).toBeNull();
  expect((await db.query("select body from fd_thoughts")).rows).toEqual([{ body: SECRET }]);
});

test("a lock that is on asks when the demo is left: somebody else may be holding the device", async ({
  page,
}) => {
  await open(page);
  // As on a device where the passcode was typed once.
  await page.evaluate(() =>
    localStorage.setItem(
      "fd-lock",
      JSON.stringify({
        verifier: "invented",
        shape: { kind: "digits", length: 6 },
        after: null,
        version: 1,
        stale: false,
        fails: 0,
        until: 0,
      }),
    ),
  );
  await toSettings(page);
  await settings(page).getByRole("switch", { name: "Lock" }).click();
  await settings(page).getByRole("button", { name: "Open the demo" }).click();
  await page.waitForURL("**/demo");
  // The demo has a lock of its own, and it is off.
  await expect(field(page)).toBeVisible();
  await onSign(page, "Exit");
  await page.waitForURL((url) => url.pathname === "/");
  await expect(sheet(page, "lock")).toBeVisible();
});

test.describe("The journeys", () => {
  // What is pressed is pressed by the page itself, and moves as if the owner had.
  test.use({ checkInvariants: false });
  const NAMES = [
    "A new Feed",
    "An ordinary day",
    "Looking back",
    "On the train",
    "Another device",
    "Making it yours",
    "Your Supabase",
    "By night",
    "A first night",
  ];
  /** What each of them begins with. */
  const FIRST = [
    "Feed keeps everything",
    "You press its icon",
    "Yesterday’s paper",
    "Hardly any signal",
    "A new phone",
    "The settings are behind",
    "Everything that goes between",
    "It is late",
    "The server lost the secret",
  ];
  const playing = (page: Page) => page.getByRole("region", { name: "The journey" });
  const list = async (page: Page) => {
    await onSign(page, "Journeys");
    return page.getByRole("region", { name: "Journeys" });
  };
  const at = (page: Page, quick: number) =>
    page.evaluate((by) => sessionStorage.setItem("fd-demo-quick", String(by)), quick);
  const start = async (page: Page, name: string, quick: number) => {
    await at(page, quick);
    const there = await list(page);
    await there.getByRole("button", { name }).click();
  };
  const key = (page: Page, name: string) =>
    playing(page).getByRole("button", { name, exact: true });
  /** The sheet with a name has gone, and what is under it can be seen. */
  const arrived = (page: Page) =>
    expect(page.locator('html:not([data-card]), html[data-card="goes"]')).toBeAttached({
      timeout: 60_000,
    });
  const part = (page: Page) =>
    playing(page).getByRole("slider").getAttribute("aria-valuetext", { timeout: 30_000 });
  // (Between two pages there is nobody to ask.)
  const kept = (page: Page, key: string) =>
    page.evaluate((of) => sessionStorage.getItem(of), key).catch(() => undefined);
  /** What a journey writes down, once it is there. (Read once: the page may be left just after.) */
  const writtenDown = async (page: Page, key: string, timeout: number) => {
    let found: string | null | undefined;
    await expect.poll(async () => (found = await kept(page, key)), { timeout }).toBeTruthy();
    return JSON.parse(found as string);
  };

  test("the list has all of them, and each is tested here", async ({ page }) => {
    await openDemo(page);
    const names = await (
      await list(page)
    )
      .locator(".demo-journey span")
      .evaluateAll((all) => all.map((each) => each.firstChild?.textContent));
    expect(names).toEqual(NAMES);
  });

  for (const [i, name] of NAMES.entries()) {
    test(`${i + 1}, ${name}, plays from its beginning to its end`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName === "chromium", "There all nine are played at once: shown.spec.ts");
      test.setTimeout(240_000);
      const wrong: string[] = [];
      page.on("pageerror", (error) => wrong.push(error.message));
      await openDemo(page);
      await start(page, name, 0.15);
      await expect(playing(page)).toBeVisible({ timeout: 30_000 });
      // It goes from page to page by itself. What it could not do is written down.
      const over = `fd-demo-over-${i}`;
      expect(await writtenDown(page, over, 220_000)).toMatchObject({ missed: [] });
      expect(wrong).toEqual([]);
      // The next one begins. After the last there is the list again, on a page to look around on.
      if (i + 1 < NAMES.length)
        await expect(playing(page)).toContainText(FIRST[i + 1] as string, { timeout: 30_000 });
      else await expect(page.getByRole("region", { name: "Journeys" })).toBeVisible();
    });
  }

  for (const [i, name] of NAMES.entries()) {
    test(`${i + 1}, ${name}, is taken to each of its parts at once`, async ({ page }) => {
      test.setTimeout(240_000);
      await openDemo(page);
      await start(page, name, 1);
      const line = playing(page).getByRole("slider");
      await expect(line).toBeVisible({ timeout: 30_000 });
      const many = Number(await line.getAttribute("aria-valuemax"));
      const slow: number[] = [];
      // From the last to the first: each of them is a way through everything before it. Then on
      // from each to the next: what one began is still going on.
      const back = Array.from({ length: many - 1 }, (_, i) => many - i);
      for (const to of [...back, ...back.toReversed().slice(1)]) {
        await page.evaluate(() => sessionStorage.removeItem("fd-demo-jumps"));
        const { width } = (await line.boundingBox()) as { width: number };
        // (Where the part is on the line, which is cut by how long each takes.)
        const place = await page.evaluate((nth) => {
          const all = [...document.querySelectorAll(".demo-bar .line path:not(.done)")];
          const box = (all[nth - 1] as Element).getBoundingClientRect();
          const along = document.querySelector(".demo-bar .along") as Element;
          return box.left + box.width / 2 - along.getBoundingClientRect().left;
        }, to);
        expect(place).toBeLessThan(width);
        await line.click({ position: { x: place, y: 9 } });
        const [{ ms }] = await writtenDown(page, "fd-demo-jumps", 60_000);
        slow.push(ms);
        expect(await line.getAttribute("aria-valuenow")).toBe(String(to));
        await arrived(page);
        const { missed } = await writtenDown(page, "fd-demo-journey", 10_000);
        expect(missed).toEqual([]);
      }
      test.info().annotations.push({ type: "jumps", description: slow.join(", ") });
    });
  }

  test("a touch has it stand still, and the space bar is one", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await (await list(page)).getByRole("button", { name: "An ordinary day" }).click();
    const bar = playing(page);
    await expect(bar).toContainText("A new edition", { timeout: 30_000 });
    const open = page.getByRole("button", { name: "Open it" });
    await expect(open).toBeVisible();
    await arrived(page);
    // It presses nothing.
    await page.locator(".demo-pane").click({ position: { x: 200, y: 400 } });
    await expect(page.getByText("Touch to go on")).toHaveCSS("opacity", "1");
    // (Whatever stands still, the minute may turn.)
    const words = async () =>
      (await page.locator("[data-view='write']").innerText()).replace(/\d+:\d\d [ap]m/, "");
    const far = () => bar.locator(".done").first().getAttribute("d");
    await page.waitForTimeout(600);
    const [face, was] = [await words(), await far()];
    await page.waitForTimeout(5000);
    await expect(open).toBeVisible();
    expect(await words()).toBe(face);
    expect(await far()).toBe(was);
    await page.keyboard.press(" ");
    await expect(page.getByText("Touch to go on")).toHaveCSS("opacity", "0");
    await expect(bar).toContainText("Something crosses your mind", { timeout: 30_000 });
    // A phone's own keyboard stays away from what is written by itself, and so does the owner's.
    await expect(field(page)).toHaveAttribute("inputmode", "none");
    await page.keyboard.type("zzz");
    await expect(field(page)).toHaveValue(/^It s/, { timeout: 30_000 });
    expect(await field(page).inputValue()).not.toContain("z");
  });

  test("the keys go back and on as in a music player", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await (await list(page)).getByRole("button", { name: "Play all" }).click();
    const bar = playing(page);
    await expect(bar).toContainText(FIRST[0] as string, { timeout: 30_000 });
    // There is nothing before the beginning.
    await expect(key(page, "The part before")).toBeDisabled();
    await expect(key(page, "The journey before")).toBeDisabled();
    await arrived(page);
    await expect(key(page, "The journey before")).toBeEnabled({ timeout: 10_000 });
    await key(page, "The next journey").click();
    await expect(bar).toContainText(FIRST[1] as string, { timeout: 30_000 });
    // Right after its beginning, back is the one before.
    await key(page, "The journey before").click();
    await expect(bar).toContainText(FIRST[0] as string, { timeout: 30_000 });
    await key(page, "The next journey").click();
    await expect(bar).toContainText(FIRST[1] as string, { timeout: 30_000 });
    // (It is on its way there over another page, and between two pages nobody hears a key.)
    await arrived(page);
    await key(page, "The next part").click();
    await arrived(page);
    expect(await part(page)).toBe("A new edition");
    await key(page, "The next part").click();
    await arrived(page);
    expect(await part(page)).toBe("Printing");
    // Later than that it is this one again.
    await page.waitForTimeout(4000);
    await key(page, "The part before").click();
    await arrived(page);
    expect(await part(page)).toBe("Printing");
    await key(page, "The part before").click();
    await arrived(page);
    expect(await part(page)).toBe("A new edition");
    await page.waitForTimeout(4000);
    await key(page, "The journey before").click();
    await expect(bar).toContainText(FIRST[1] as string, { timeout: 30_000 });
    await arrived(page);
    // The last has none after it, and its last part none either.
    await key(page, "Stop the journey").click();
    await page.evaluate(() =>
      sessionStorage.setItem("fd-demo-left", JSON.stringify({ journey: 8, part: 3 })),
    );
    await (await list(page)).getByRole("button", { name: "Go on with 9, A first night" }).click();
    await arrived(page);
    await expect(key(page, "The next part")).toBeDisabled();
    await expect(key(page, "The next journey")).toBeDisabled();
  });

  test("the bar lies over the page, folds into a ring, and stays as it is", async ({ page }) => {
    test.slow();
    await openDemo(page);
    // Nothing of the page is where it would not be without the demo.
    const places = () =>
      page.locator('[data-view="write"]').evaluate((at) =>
        [at, ...at.querySelectorAll("h1, button, textarea")].map((each) => {
          const { x, y, width, height } = each.getBoundingClientRect();
          return [x, y, width, height].map(Math.round).join(" ");
        }),
      );
    const free = await places();
    await start(page, "An ordinary day", 1);
    const bar = playing(page);
    await expect(bar).toContainText("A new edition", { timeout: 30_000 });
    await arrived(page);
    await page.locator(".demo-pane").click({ position: { x: 200, y: 400 } });
    expect((await places()).at(0)).toBe(free.at(0));
    expect((await places()).at(1)).toBe(free.at(1));
    const box = () => bar.locator("rect").evaluate((at) => at.getBoundingClientRect().toJSON());
    const open = await box();
    expect([open.width, open.height]).toEqual([
      isWide(page) ? 420 : Math.min(386, (page.viewportSize()?.width ?? 0) - 16),
      108,
    ]);
    await key(page, "Collapse").click();
    await expect.poll(async () => (await box()).width).toBe(20);
    const ring = await box();
    expect(ring.right).toBe((page.viewportSize()?.width ?? 0) - 2);
    // Standing still there is a small sign in it.
    await expect(bar.locator(".stands")).toHaveCSS("opacity", "1");
    // It is a ring on the next page as well, from its first paint.
    await page.locator(".demo-pane").click({ position: { x: 200, y: 400 } });
    await expect(bar.locator(".stands")).toHaveCSS("opacity", "0");
    await expect(bar).toContainText("Something crosses your mind", { timeout: 30_000 });
    expect((await box()).width).toBe(20);
    await key(page, "Open the bar").click();
    await expect.poll(async () => (await box()).width).toBe(open.width);
    // Drawn along the line, a finger is told the name of the part, and let go it goes there.
    const line = bar.getByRole("slider");
    const { x, y, width } = (await line.boundingBox()) as { x: number; y: number; width: number };
    await page.mouse.move(x + 20, y + 9);
    await page.mouse.down();
    await page.mouse.move(x + width - 12, y + 9, { steps: 6 });
    const last = isWide(page) ? "Thrown away" : "A blank page";
    await expect(bar.locator("p")).toHaveText(last);
    await page.mouse.up();
    await arrived(page);
    expect(await part(page)).toBe(last);
  });

  test("with less motion the bar changes at once, and the journey plays all the same", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openDemo(page);
    await start(page, "An ordinary day", 0.3);
    const bar = playing(page);
    await expect(bar).toContainText("A new edition", { timeout: 30_000 });
    await arrived(page);
    await key(page, "Collapse").click();
    // (Two frames, and not half a second.)
    const width = await bar
      .locator("rect")
      .evaluate(
        (at) =>
          new Promise<number>((done) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => done(at.getBoundingClientRect().width)),
            ),
          ),
      );
    expect(width).toBe(20);
    await expect(bar).toContainText("Something crosses your mind", { timeout: 30_000 });
    await expect(bar).toContainText("Today’s paper", { timeout: 60_000 });
  });

  test("stopped, one is where it was, with everything one’s own to press", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await start(page, "An ordinary day", 1);
    await expect(playing(page)).toContainText("A new edition", { timeout: 30_000 });
    await key(page, "The next part").click();
    await arrived(page);
    await key(page, "Stop the journey").click();
    await expect(demoSlip(page)).toBeVisible();
    await expect(field(page)).not.toHaveAttribute("inputmode");
    await field(page).fill("Mine again.");
    // It goes on in the part where it was stopped.
    await (await list(page)).getByRole("button", { name: "Go on with 2, An ordinary day" }).click();
    await expect(playing(page)).toBeVisible();
    await arrived(page);
    expect(await part(page)).toBe("Printing");
  });

  test("nothing of a journey makes the page longer than the screen", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await page.addInitScript(() => {
      const seen = { most: 0 };
      Object.assign(window, { seen });
      setInterval(() => {
        const { scrollHeight, clientHeight } = document.documentElement;
        seen.most = Math.max(seen.most, scrollHeight - clientHeight);
      }, 4);
    });
    // (Its keyboard comes and goes, and its finger waits below the page.)
    await start(page, "A new Feed", 1);
    await expect(playing(page)).toContainText("Each is looked at", { timeout: 60_000 });
    await expect(page.locator(".demo-hand")).toHaveCount(1);
    expect(
      await page.evaluate(() => (window as unknown as { seen: { most: number } }).seen.most),
    ).toBe(0);
  });

  test("stopped in the middle of something, nothing goes on", async ({ page }) => {
    test.slow();
    await openDemo(page);
    await start(page, "An ordinary day", 1);
    await expect(field(page)).toHaveValue(/^It sn/, { timeout: 60_000 });
    await key(page, "Stop the journey").click();
    await expect(page.locator(".demo-finger")).toHaveCount(0);
    const words = await field(page).inputValue();
    await page.waitForTimeout(1500);
    expect(await field(page).inputValue()).toBe(words);
    await expect(page.locator(".demo-finger")).toHaveCount(0);
  });

  test("each part of the line is as long as it takes", async ({ page }) => {
    test.setTimeout(240_000);
    await openDemo(page);
    await start(page, "A first night", 1);
    const { took } = (await writtenDown(page, "fd-demo-over-8", 220_000)) as { took: number[] };
    const size = isWide(page) ? "computer" : "phone";
    const known = JSON.parse(
      readFileSync(fromRoot("apps/web/components/demo/lengths.json"), "utf8"),
    )[size]["A first night"] as number[];
    const all = (each: number[]) => each.reduce((sum, ms) => sum + ms, 0);
    // (A slower machine takes longer for all of it, and the parts are of the same share.)
    const shares = (each: number[]) => each.map((ms) => ms / all(each));
    shares(took).forEach((share, i) => expect(share).toBeCloseTo(shares(known)[i] as number, 1));
  });

  test("a journey by night is by night, whatever the page before it still had to do", async ({
    page,
  }) => {
    await openDemo(page);
    // The app that is left reads its own setting, and puts it back. (From inside that page: asked from
    // here, a slow machine has the next one open by then, and it is that one that gets the day.)
    await page.evaluate(() => {
      const html = document.documentElement;
      new MutationObserver((_, watch) => {
        if (html.dataset.theme !== "night") return;
        watch.disconnect();
        html.dataset.theme = "day";
        sessionStorage.setItem("fd-theme", "day");
        sessionStorage.setItem("qa-put-back", "yes");
      }).observe(html, { attributes: true, attributeFilter: ["data-theme"] });
    });
    await start(page, "By night", 1);
    // No cursor blinks through the sheet with its name; what is written after it is written.
    await expect(page.locator('html[data-card=""]')).toBeAttached({ timeout: 30_000 });
    await expect(page.locator(".stage[data-sync]")).toBeAttached();
    await expect(field(page)).not.toBeFocused();
    await expect(playing(page)).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => sessionStorage.getItem("qa-put-back"))).toBe("yes");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "night");
    await expect(field(page)).toHaveValue(/^The street/, { timeout: 30_000 });
    await expect(field(page)).toBeFocused();
  });

  test("a journey that is loaded again half way goes on from its part, in a world of its own", async ({
    page,
  }) => {
    test.slow();
    await openDemo(page);
    await start(page, "Looking back", 0.3);
    await arrived(page);
    // It has gone to another day by now.
    await expect(page).toHaveURL(/\/20\d\d-\d\d-\d\d$/, { timeout: 60_000 });
    const was = (await part(page))?.split(",")[0];
    await page.reload();
    await expect(page.locator('html[data-card=""]')).toBeAttached({ timeout: 30_000 });
    await arrived(page);
    await expect(playing(page)).toBeVisible({ timeout: 30_000 });
    expect((await part(page))?.split(",")[0]).toBe(was);
    // What it does from there on, it can do.
    await page.waitForTimeout(6000);
    const at = JSON.parse((await kept(page, "fd-demo-journey")) ?? "{}") as { missed: string[] };
    expect(at.missed).toEqual([]);
  });

  test("a journey is in the viewer's own day or night, on every frame", async ({ page }) => {
    test.slow();
    await page.emulateMedia({ colorScheme: "dark" });
    const seen: string[] = [];
    await page.exposeFunction("__worn", (colour: string) => seen.push(colour));
    const watch = () => {
      const look = () => {
        // (What is under the page and behind the clock, and the sheet with a name.)
        if (document.body) {
          const { color } = getComputedStyle(document.body);
          void (window as unknown as { __worn: (colour: string) => void }).__worn(color);
        }
        requestAnimationFrame(look);
      };
      look();
    };
    await openDemo(page);
    await expect(page.locator(".stage")).toHaveAttribute("data-theme", "night");
    await page.addInitScript(watch);
    await page.evaluate(watch);
    await start(page, "An ordinary day", 0.3);
    await expect(playing(page)).toContainText("A new edition", { timeout: 30_000 });
    await arrived(page);
    await expect(playing(page)).toContainText("Something crosses your mind", { timeout: 30_000 });
    // The words are light on every one of them, whichever paper it is.
    const dark = seen.filter((colour) =>
      (colour.match(/\d+/g) ?? []).slice(0, 3).some((each) => Number(each) < 128),
    );
    expect(seen.length).toBeGreaterThan(20);
    expect(dark).toEqual([]);
  });

  test("what is said of it fits its two lines on a phone", async ({ page }) => {
    const said = readFileSync(fromRoot("apps/web/components/demo/journeys.ts"), "utf8");
    const words = [...said.matchAll(/\bsays:\s*"((?:[^"\\]|\\.)+)"/g)].map((each) => each[1]);
    expect(words.length).toBeGreaterThan(80);
    await page.setViewportSize({ width: 402, height: 812 });
    await openDemo(page);
    await start(page, NAMES[1] as string, 1);
    const line = playing(page).locator("p");
    await expect(line).toBeVisible({ timeout: 30_000 });
    await key(page, "Stand still").click();
    const long = await line.evaluate((at, all) => {
      const span = at.firstElementChild as HTMLElement;
      const height = Number.parseFloat(getComputedStyle(at).lineHeight);
      return all.filter((each) => {
        span.textContent = each as string;
        return span.getBoundingClientRect().height > height * 2 + 2;
      });
    }, words);
    expect(long).toEqual([]);
  });
});

test("setting up in the demo ends in a Feed that nobody has written in", async ({ page }) => {
  await page.goto("/demo/setup");
  // It takes whatever is typed: nothing of it goes anywhere.
  await page.getByLabel("Supabase address").fill("https://supabase.example");
  await page.getByLabel("Publishable key").fill("invented");
  await page.getByLabel("Secret key").fill("invented too");
  await page.getByRole("button", { name: "Connect" }).click();
  for (const name of ["Choose a passcode", "Once more"]) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await still(page);
    await page.keyboard.type("271828");
  }
  await page.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("button", { name: "Print the first edition" }).click();
  await page.waitForURL("**/demo");
  await expect(write(page).getByRole("button", { name: "Print it" })).toBeVisible();
  await expect(page.locator(".wheel")).toHaveText("0");
});

test("a gate that leaves out only /demo and /api lets the app keep itself, and stay new", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "what a service worker asks for is only seen in Chromium");
  // As behind Cloudflare Access when its session has run out: nothing else is answered.
  const shut: string[] = [];
  let first = true;
  await context.route("**/*", (route) => {
    const { pathname, origin } = new URL(route.request().url());
    const own = origin === new URL(page.url() === "about:blank" ? "http://x" : page.url()).origin;
    if (own && !first && !/^\/(demo|api)(\/|$)/.test(pathname)) {
      shut.push(pathname);
      return route.fulfill({ status: 302, headers: { Location: "https://gate.example/" } });
    }
    return route.continue();
  });
  await open(page);
  first = false;
  await workerReady(page);
  expect(shut, "asked for behind the gate").toEqual([]);
  await page.reload();
  await inStep(page);
  await page.goto("/papers");
  await expect(papers(page)).toBeVisible();
  expect(shut).toEqual([]);
  if (isWide(page)) await expect(write(page)).toBeVisible();
});

/** Every text of a zip, one after another. */
const unzipped = (zip: Buffer): string =>
  unzip(new Uint8Array(zip))
    .map((entry) => new TextDecoder().decode(entry.data))
    .join("\n");
