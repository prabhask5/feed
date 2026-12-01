// The design: the toolkit specimen, and the screens that are still drawings of what is to be
// built, on the demo archive.
// Each test ends with the screen-wide invariants, which is most of the point.
import { expect, test } from "./support/fixtures.ts";

const NOW = new Date("2026-11-30T21:30:00");

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
});

test("the specimen shows every primitive by day and by night", async ({ page }) => {
  await page.goto("/design");
  for (const theme of ["day", "night"]) {
    const sheet = page.getByRole("region", { name: `The toolkit by ${theme}` });
    await expect(sheet.getByRole("heading", { level: 3 })).toHaveCount(10);
    expect(await sheet.locator(".ornaments figure").count()).toBeGreaterThanOrEqual(60);
  }
  await expect(page.getByRole("link", { name: "Search results" })).toHaveCount(1);
});

test.describe("screens to come", () => {
  test("sketch: a drawing in progress and its tools", async ({ page }) => {
    await page.goto("/design/sketch");
    await expect(page.getByRole("img", { name: /A drawing in progress/ })).toBeVisible();
    await expect(
      page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("button"),
    ).toHaveCount(11);
  });

  test("search: results by year, with the matches swiped", async ({ page }) => {
    await page.goto("/design/search");
    await expect(page.getByText(/thoughts mention “rain”/)).toBeVisible();
    await expect(page.locator("mark.swiped").first()).toHaveText(/rain/i);
    await page.getByLabel("Search your thoughts").fill("heron");
    await expect(page.getByText(/thoughts mention “heron”/)).toBeVisible();
    await expect(page.locator("mark.swiped").first()).toHaveText(/heron/i);
  });

  test("places: a pencil map with the cities of the archive", async ({ page }) => {
    await page.goto("/design/places");
    const map = page.getByRole("img", { name: /A map of where/ });
    await expect(map.locator(".map-pin")).not.toHaveCount(0);
    await expect(map.getByText("Kyoto")).toBeVisible();
    await expect(page.locator(".place-list li")).toHaveCount(8);
  });

  test("almanac: the year book of last year", async ({ page }) => {
    await page.goto("/design/almanac");
    await expect(page.getByRole("img", { name: "2025" })).toBeVisible();
    await expect(page.locator(".year-count")).toHaveText(/thoughts · .* words · .* places/);
    await expect(page.locator(".months figure")).toHaveCount(12);
    await expect(page.getByRole("heading", { name: "The busiest day" })).toBeVisible();
  });

  test("lock: a keypad, and no thought on the page", async ({ page }) => {
    await page.goto("/design/lock");
    await page.getByRole("button", { name: "4" }).click();
    await page.getByRole("button", { name: "2" }).click();
    await expect(page.locator(".lock-dots")).toHaveAccessibleName("two of six digits entered");
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.locator(".lock-dots")).toHaveAccessibleName("one of six digits entered");
    await expect(page.locator(".thought")).toHaveCount(0);
    await expect(page.getByRole("navigation")).toHaveCount(0);
  });

  test("type: the three faces", async ({ page }) => {
    await page.goto("/design/type");
    await expect(page.getByRole("heading", { level: 2 })).toHaveCount(4);
    await expect(page.locator(".stamp")).toHaveCount(3);
  });
});
