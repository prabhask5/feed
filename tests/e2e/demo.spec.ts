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
  slip,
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
const showMe = async (page: Page, scene: string) => {
  await demoSlip(page).getByRole("button", { name: "Show me" }).click();
  await page
    .getByRole("region", { name: "Show me" })
    .getByRole("button", { name: scene, exact: true })
    .click();
};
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
  await settings(page).getByRole("switch", { name: "Demo mode" }).click();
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
  await settings(page).getByRole("switch", { name: "Demo mode" }).click();
  await page.waitForURL("**/demo");
  // The demo has a lock of its own, and it is off.
  await expect(field(page)).toBeVisible();
  await demoSlip(page).getByRole("button", { name: "Exit" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(sheet(page, "lock")).toBeVisible();
});

test.describe("Show me", () => {
  // What it shows is pressed by the page itself, and moves as if the owner had.
  test.use({ checkInvariants: false });
  test("everything in it plays, and nothing goes wrong on the page", async ({ page }) => {
    test.setTimeout(420_000);
    const wrong: string[] = [];
    page.on("pageerror", (error) => wrong.push(error.message));
    await openDemo(page);
    await demoSlip(page).getByRole("button", { name: "Show me" }).click();
    const scenes = await page.locator("button.demo-scene").allTextContents();
    expect(scenes.length).toBeGreaterThan(50);
    await demoSlip(page).getByRole("button", { name: "Close" }).click();
    /** What says that a scene has come to what it is about. */
    const comesTo: Record<string, () => Promise<void>> = {
      "Setting up: a key is wrong": () =>
        expect(page.getByText("The service role key was refused.")).toBeVisible(),
      "Setting up: the tables have to be made by hand": () =>
        expect(page.getByRole("button", { name: "Check again" })).toBeVisible(),
      "Setting up: no live updates": () =>
        expect(page.getByRole("heading", { name: "Choose a passcode" })).toBeVisible(),
      "Signing in: too many tries": () => expect(page.getByText(/Too many tries/)).toBeVisible(),
      "The first time on a device": () => expect(sheet(page, "first")).toBeVisible(),
      "Too many tries": () => expect(page.getByText(/Too many tries/)).toBeVisible(),
      "Two written with no signal, then sent": () =>
        expect(page.locator(".stage[data-away]")).toHaveCount(1),
      "The server will not take a thought": () =>
        expect(slip(page)).toContainText("would not take a thought"),
      "Signed out from somewhere else": () => expect(slip(page)).toContainText("Sign in to send"),
      "One more is printed there": () => expect(slip(page)).toContainText("One more from another"),
      "One is thrown away there": () => expect(slip(page)).toContainText("has changed on another"),
      "The same story edited on both": () =>
        expect(page.getByText("Edited on two devices")).toBeVisible(),
      "Thrown away, with a way back": () => expect(slip(page)).toContainText("Thrown away."),
      "Today, before anything is printed": () =>
        expect(page.getByText("Nothing happened today. Yet.")).toBeVisible(),
      "Too early for a crossword": () =>
        expect(page.getByText("Too early for a crossword.")).toBeVisible(),
      "A search that finds nothing": () =>
        expect(page.getByText(/^Nothing printed mentions/)).toBeVisible(),
      "A token is cut out": () => expect(page.getByText("Shown this once")).toBeVisible(),
      "The device will not say where it is": () =>
        expect(page.getByText("This device would not say.")).toBeVisible(),
      "The wire, on a busy minute": () =>
        expect(sheet(page, "page").locator(".times i").nth(5)).toBeVisible(),
      "The wire goes dead, and comes back": () =>
        expect(page.locator(".dials > div", { hasText: "Database" })).toContainText("Answers"),
      "Your Supabase does not answer": () =>
        expect(page.getByRole("heading", { name: "What went wrong" })).toBeVisible(),
      "The connection is tested": () => expect(page.getByText("All of it works.")).toBeVisible(),
      "Tested: a key is refused": () =>
        expect(page.locator(".checks li[data-wrong]")).toHaveText(/service role key/),
      "Tested: no live updates": () =>
        expect(page.locator(".checks li[data-wrong]")).toHaveText(/tells of changes/),
      "The tables are brought up to date": () =>
        expect(page.getByText("2 changes were made to the tables.")).toBeVisible(),
      "The tables, by hand": () => expect(page.getByText("Setup SQL")).toBeVisible(),
      "A reset that was left on": () =>
        expect(page.getByRole("alert").filter({ hasText: "RESET_PASSCODE" })).toBeVisible(),
      "A file to bring in": () =>
        expect(page.getByText(/^2 thoughts, from 1 May 2020/)).toBeVisible(),
    };
    for (const scene of scenes) {
      await test.step(scene, async () => {
        await showMe(page, scene);
        await comesTo[scene]?.();
        await page.waitForTimeout(400);
        await expect(demoSlip(page)).toBeVisible();
      });
      expect(wrong, scene).toEqual([]);
    }
  });

  const touring = (page: Page) => demoSlip(page).filter({ hasText: /\d+\/\d+ · / });
  const goOnFrom = async (page: Page, step: number, quick: number) => {
    await page.evaluate(
      ([at, fast]) => {
        sessionStorage.setItem("fd-demo-left", at as string);
        sessionStorage.setItem("fd-demo-quick", fast as string);
      },
      [String(step - 1), String(quick)],
    );
    await demoSlip(page).getByRole("button", { name: "Show me" }).click();
  };

  test("all of it plays by itself, one thing after another", async ({ page }) => {
    test.setTimeout(420_000);
    await openDemo(page);
    await page.evaluate(() => sessionStorage.setItem("fd-demo-quick", "0.15"));
    await demoSlip(page).getByRole("button", { name: "Show me" }).click();
    await page.getByRole("button", { name: "Play everything" }).click();
    await expect(touring(page)).toContainText("1/");
    // It goes from page to page, and ends where one can look around again.
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("fd-demo-missed")).catch(() => null), {
        timeout: 400_000,
      })
      .not.toBeNull();
    expect(await page.evaluate(() => sessionStorage.getItem("fd-demo-missed"))).toBe("[]");
    await expect(demoSlip(page).getByRole("button", { name: "Show me" })).toBeVisible();
  });

  test("it can be held, taken a step on or back, stopped, and gone on with", async ({ page }) => {
    await openDemo(page);
    await goOnFrom(page, 10, 1);
    await page.getByRole("button", { name: "Go on from 10" }).click();
    const tour = touring(page);
    await expect(tour).toContainText("10/");
    await tour.getByRole("button", { name: "Hold it" }).click();
    await page.waitForTimeout(12_000);
    await expect(tour).toContainText("10/");
    await tour.getByRole("button", { name: "Go on", exact: true }).click();
    await expect(tour).toContainText("11/");
    await tour.getByRole("button", { name: "The one before" }).click();
    await expect(tour).toContainText("10/");
    await tour.getByRole("button", { name: "The next one" }).click();
    await expect(tour).toContainText("11/");
    // A touch on the page holds it, as it does a film, and presses nothing.
    const before = address(page);
    await page.mouse.click(200, 400);
    await expect(tour.getByRole("button", { name: "Go on", exact: true })).toBeVisible();
    expect(address(page)).toBe(before);
    await tour.getByRole("button", { name: "Stop" }).click();
    await expect(demoSlip(page).getByRole("button", { name: "Show me" })).toBeVisible();
    await demoSlip(page).getByRole("button", { name: "Show me" }).click();
    await expect(page.getByRole("button", { name: "Go on from 11" })).toBeVisible();
  });
});

test("setting up in the demo ends in a Feed that nobody has written in", async ({ page }) => {
  await page.goto("/demo/setup");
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
