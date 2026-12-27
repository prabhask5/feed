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
  // What scrolls goes out of sight under the slip on a phone. A wide page has it beside the sheets.
  const shade = await write(page).evaluate((at) => getComputedStyle(at, "::before").height);
  expect(shade).toBe(isWide(page) ? "0px" : "62px");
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
  await demoSlip(page).getByRole("button", { name: "Exit" }).click();
  await page.waitForURL("**/signin");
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
  await expect(page_.getByRole("status")).toContainText("2 thoughts brought in");
  expect(asked, "asked for outside /demo").toEqual([]);

  // Feed opened anew is the journal, whatever this tab is.
  const other = await context.newPage();
  await other.goto("/paper");
  await expect(other.locator(".demo-slip")).toHaveCount(0);
  await expect(paper(other).getByText(SECRET)).toBeVisible();
  await other.close();

  await demoSlip(page).getByRole("button", { name: "Exit" }).click();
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
  await demoSlip(page).getByRole("button", { name: "Exit" }).click();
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
  const playing = (page: Page) => page.getByRole("region", { name: "The journey" });
  const list = async (page: Page) => {
    await demoSlip(page).getByRole("button", { name: "Journeys" }).click();
    return page.getByRole("region", { name: "Journeys" });
  };
  const start = async (page: Page, name: string, quick: number) => {
    await page.evaluate((by) => sessionStorage.setItem("fd-demo-quick", String(by)), quick);
    const there = await list(page);
    await there.getByRole("button", { name }).click();
  };
  const kept = (page: Page, key: string) =>
    page.evaluate((of) => sessionStorage.getItem(of), key).catch(() => undefined);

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
    test(`${i + 1}, ${name}, plays from its beginning to its end`, async ({ page }) => {
      test.setTimeout(240_000);
      const wrong: string[] = [];
      page.on("pageerror", (error) => wrong.push(error.message));
      await openDemo(page);
      await start(page, name, 0.15);
      await expect(playing(page)).toBeVisible({ timeout: 30_000 });
      // It goes from page to page by itself. What it could not do is written down.
      await expect.poll(() => kept(page, "fd-demo-missed"), { timeout: 220_000 }).toBeTruthy();
      expect(await kept(page, "fd-demo-missed")).toBe("[]");
      expect(wrong).toEqual([]);
      // It ends where one can look around, with the list to choose from.
      await expect(page.getByRole("region", { name: "Journeys" })).toBeVisible();
    });
  }

  test("a touch has it stand still, and it can be begun again, passed over and stopped", async ({
    page,
  }) => {
    test.slow();
    await openDemo(page);
    const all = await list(page);
    await all.getByRole("button", { name: "Play all" }).click();
    const bar = playing(page);
    await expect(bar).toContainText("Feed keeps everything", { timeout: 30_000 });
    // It passes over to the next, under a sheet with its name on it.
    await bar.getByRole("button", { name: "The next journey" }).click();
    await expect(bar).toContainText("A new edition", { timeout: 30_000 });
    // A touch on the page has all of it stand still, and presses nothing.
    const key = page.getByRole("button", { name: "Open it" });
    await expect(key).toBeVisible();
    await page.getByRole("button", { name: "Stand still" }).click({ position: { x: 200, y: 400 } });
    await expect(page.getByText("Touch to go on")).toBeVisible();
    // (Whatever stands still, the minute may turn.)
    const words = async () =>
      (await page.locator("[data-view='write']").innerText()).replace(/\d+:\d\d [ap]m/, "");
    const face = await words();
    await page.waitForTimeout(5000);
    await expect(key).toBeVisible();
    expect(await words()).toBe(face);
    await page.getByText("Touch to go on").click();
    await expect(bar).toContainText("Something crosses your mind", { timeout: 30_000 });
    // A phone's own keyboard stays away from what is written by itself.
    await expect(field(page)).toHaveAttribute("inputmode", "none");
    // From its beginning.
    await bar.getByRole("button", { name: "From its beginning" }).click();
    await expect(bar).toContainText("A new edition", { timeout: 30_000 });
    // Stopped, one is where it was, with everything one's own to press; and it goes on from there.
    await bar.getByRole("button", { name: "Stop here" }).click();
    await expect(demoSlip(page)).toBeVisible();
    await expect(field(page)).not.toHaveAttribute("inputmode");
    await field(page).fill("Mine again.");
    await expect(
      (await list(page)).getByRole("button", { name: "Go on with 2, An ordinary day" }),
    ).toBeVisible();
  });

  test("a journey by night is by night, whatever the page before it still had to do", async ({
    page,
  }) => {
    await openDemo(page);
    await start(page, "By night", 1);
    // The app that is left reads its own setting, and puts it back.
    await expect(page.locator("html")).toHaveAttribute("data-theme", "night");
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "day";
      sessionStorage.setItem("fd-theme", "day");
    });
    // No cursor blinks through the sheet with its name; what is written after it is written.
    await expect(page.locator('html[data-card=""]')).toBeAttached({ timeout: 30_000 });
    await expect(page.locator(".stage[data-sync]")).toBeAttached();
    await expect(field(page)).not.toBeFocused();
    await expect(playing(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "night");
    await expect(field(page)).toHaveValue(/^The street/, { timeout: 30_000 });
    await expect(field(page)).toBeFocused();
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
    await page.getByRole("button", { name: "Hold it" }).click();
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
  await page.getByLabel("Anon key").fill("invented");
  await page.getByLabel("Service role key").fill("invented too");
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByRole("heading", { name: "Choose a passcode" })).toBeVisible();
  for (const _ of ["first", "again"]) {
    await page.waitForTimeout(1500);
    await page.keyboard.type("271828");
  }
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
