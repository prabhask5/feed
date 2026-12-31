// The journal with the network off (spec 16), on the phone it is made for: after one launch
// online, every screen there is opens, reads and writes with no network at all.
import { expect, test } from "../e2e/support/fixtures.ts";
import {
  back,
  emptyJournal,
  field,
  inStep,
  marker,
  offline,
  paper,
  papers,
  press,
  print,
  settingsPage,
  sheet,
  stage,
  still,
  toPaper,
  workerReady,
} from "../support/app.ts";
import { JOURNAL_URL } from "../playwright.config.ts";
import { clearLockout, PASSCODE } from "../support/journal.ts";

test.use({ baseURL: JOURNAL_URL });
test.beforeAll(async ({ playwright }) => {
  await (await emptyJournal(playwright, JOURNAL_URL)).end();
});

const mark = marker();

test("after one launch with signal, Feed opens, reads, writes and locks with none", async ({
  page,
  context,
}) => {
  // The one launch with signal: sign in on the pad, print a thought, let the app settle.
  clearLockout();
  await page.goto("/signin");
  await expect(page.locator(".keys")).not.toHaveAttribute("data-resting");
  await page.keyboard.type(PASSCODE);
  await inStep(page);
  await still(page);
  await print(page, `Written with signal. ${mark}`);
  await inStep(page);
  await workerReady(page);

  await offline(page, true);
  const failed: string[] = [];
  context.on("requestfailed", (request) => {
    // (What a page still asked for when it was left is not a failure.)
    if (!/abort|cancel/i.test(request.failure()?.errorText ?? "")) failed.push(request.url());
  });

  await page.reload();
  await expect(field(page)).toBeFocused();
  await expect(stage(page)).toHaveAttribute("data-unsent", "0");
  await print(page, `Written with none. ${mark}`);
  await expect(stage(page)).toHaveAttribute("data-unsent", "1");
  await toPaper(page);
  await expect(paper(page).locator(".lead")).toContainText(`Written with none. ${mark}`);
  await expect(paper(page).getByRole("img", { name: "Not sent yet" })).toHaveCount(1);

  // The archive and its search, made on the device and asked there.
  await press(page, "paper", "Papers", "papers");
  await page.getByRole("searchbox", { name: "Find a story" }).fill(`"with none" ${mark}`);
  await expect(papers(page).locator(".hit")).toHaveCount(1);
  await expect(papers(page).locator("mark")).toHaveText(["with ", "none", mark]);
  // The back page is counted on the device, and every page of the settings opens.
  await press(page, "papers", "Back page", "back");
  await expect(back(page)).toContainText("Too early for a crossword.");
  for (const [name, words] of [
    ["devices", "it cannot be reached just now"],
    ["api-tokens", "Tokens are kept on your server"],
    ["write-from-anywhere", "On an iPhone"],
    ["about", "Version"],
    ["bring-in-and-take-out", "Export everything"],
    ["thrown-away", "Nothing here."],
    ["places", "Closer names"],
    ["passcode", "Ask for it"],
  ] as const) {
    await page.goto(`/settings/${name}`);
    await expect(settingsPage(page), name).toContainText(words);
  }

  // Locked at once, it opens to its pad and the passcode is checked on the device.
  await settingsPage(page)
    .getByLabel("Ask for it when you come back after")
    .selectOption("At once");
  const locked = await context.newPage();
  await locked.goto("/paper");
  await expect(sheet(locked, "lock").locator(".slots")).toBeVisible();
  await expect(locked.getByText(mark)).toHaveCount(0);
  for (const digit of PASSCODE)
    await locked.getByRole("button", { name: digit, exact: true }).click();
  await expect(paper(locked).locator(".lead")).toContainText(`Written with none. ${mark}`);
  await locked.close();
  // Nothing of the app itself was asked of a network that was not there.
  expect(failed.filter((url) => !/\/(api|rest|realtime)\//.test(url))).toEqual([]);

  await page.goto("/");
  await expect(sheet(page, "lock").locator(".slots")).toBeVisible();
  await page.keyboard.type(PASSCODE);
  await offline(page, false);
  await inStep(page);
});
