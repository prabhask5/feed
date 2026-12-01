import { expect, test } from "./support/fixtures.ts";

test("the home page opens and leads to the demo", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Feed" })).toBeVisible();
  await page.getByRole("link", { name: "demo" }).click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page.getByTestId("demo-pages").getByRole("listitem").first()).toBeVisible();
});

test("the demo shows pages of the invented archive, made in the browser", async ({
  page,
  request,
}) => {
  await page.clock.setFixedTime(new Date("2026-06-15T10:00:00"));
  await page.goto("/demo");
  const pages = page.getByTestId("demo-pages");
  await expect(pages.getByRole("heading", { level: 2 })).toHaveCount(5);
  await expect(pages.getByRole("heading", { level: 2 }).first()).toHaveText(/June 2026$/);

  const first = await pages.getByRole("listitem").first().locator("p").innerText();
  expect(first.length).toBeGreaterThan(0);
  const html = await (await request.get("/demo")).text();
  expect(html).toContain("A demo.");
  expect(html).not.toContain(first.split("\n")[0]);
});
