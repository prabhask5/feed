import { expect, test } from "./support/fixtures.ts";

test("the home page opens and leads to the demo", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Feed" })).toBeVisible();
  await page.getByRole("link", { name: "demo" }).click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.locator(".thought").first()).toBeVisible();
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
