import { ensureSetup, signIn } from "../support/journal.ts";
import { expect, test } from "./support/fixtures.ts";

test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
});

test("the journal opens to the composer, with the cursor in it and nothing of the journal in the page the server sent", async ({
  page,
}) => {
  await signIn(page);
  const sent = await (await page.request.get("/")).text();
  await page.goto("/");
  await expect(page.getByLabel("what’s on your mind")).toBeFocused();
  // The composer is in the page as the server sent it: the cursor does not wait for a script.
  expect(sent).toContain("what’s on your mind");
  expect(sent).not.toContain('class="thought');
});

test("the demo's thoughts are made in the browser and are not in the page the server sends", async ({
  page,
  request,
}) => {
  await page.goto("/demo");
  const first = await page.locator(".thought .body").first().innerText();
  expect(first.length).toBeGreaterThan(0);
  const html = await (await request.get("/demo")).text();
  expect(html).toContain("what’s on your mind");
  expect(html).not.toContain(first.split("\n")[0]);
});
