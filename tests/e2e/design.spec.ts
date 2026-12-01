// The design milestone: the toolkit specimen and every screen of the three directions, on the
// demo archive. Each test ends with the screen-wide invariants, which is most of the point.
import { expect, test } from "./support/fixtures.ts";

const DIRECTIONS = ["a", "b", "c"];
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
  await expect(page.getByRole("link", { name: "Feed", exact: true })).toHaveCount(3);
});

for (const d of DIRECTIONS) {
  test.describe(`direction ${d}`, () => {
    test("feed: days with their headings, moons and stamped thoughts", async ({ page }) => {
      await page.goto(`/design/${d}/feed`);
      await expect(
        page.getByRole("heading", { name: "Monday, the 30th of November" }),
      ).toBeVisible();
      await expect(page.getByRole("img", { name: "The moon that night" }).first()).toBeVisible();
      await expect(page.locator(".thought .stamp").first()).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveCount(5);
    });

    test("feed: more days arrive as the page is scrolled, with no live filters in it", async ({
      page,
    }) => {
      await page.goto(`/design/${d}/feed`);
      const days = page.locator(".day");
      await expect(days.nth(3)).toBeAttached();
      const before = await days.count();
      await page.evaluate(() => window.scrollBy(0, 3000));
      await expect.poll(() => days.count()).toBeGreaterThan(before);
      const filtered = await page.evaluate(
        () =>
          [...document.querySelectorAll(".book *")].filter((el) => {
            const style = getComputedStyle(el);
            return (
              style.filter !== "none" || style.backdropFilter !== "none" || el.tagName === "filter"
            );
          }).length,
      );
      expect(filtered).toBe(0);
    });

    test("feed: a thought wears the same things on every visit", async ({ page, browser }) => {
      const wear = (p: typeof page) =>
        p
          .locator(".thought")
          .evaluateAll((els) =>
            els
              .slice(0, 6)
              .map(
                (el) =>
                  `${el.getAttribute("data-thought")}|${el.getAttribute("style")}|${el.className}`,
              ),
          );
      await page.goto(`/design/${d}/feed`);
      await expect(page.locator(".thought").nth(5)).toBeAttached();
      const first = await wear(page);
      const other = await (await browser.newContext()).newPage();
      await other.clock.setFixedTime(NOW);
      await other.goto(page.url());
      await expect(other.locator(".thought").nth(5)).toBeAttached();
      expect(await wear(other)).toEqual(first);
      await other.context().close();
    });

    test("year: the title page opens the year with its numerals and bookends", async ({ page }) => {
      await page.goto(`/design/${d}/year`);
      const title = page.getByRole("listitem", { name: "The year 2026" });
      await title.scrollIntoViewIfNeeded();
      await expect(title.getByRole("img", { name: "2026" })).toBeVisible();
      await expect(title.locator(".year-count")).toHaveText(/thoughts$/);
      await expect(title.locator("blockquote")).toHaveCount(2);
    });

    test("compose: the cursor is ready, and a stamp adds the thought and keeps the cursor", async ({
      page,
    }) => {
      await page.goto(`/design/${d}/compose`);
      const field = page.getByLabel("what’s on your mind");
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(/heron/);
      await page.getByRole("button", { name: "Stamp" }).click();
      await expect(
        page.getByRole("list", { name: "Just stamped" }).getByText(/heron/),
      ).toBeVisible();
      await expect(field).toHaveValue("");
      await expect(field).toBeFocused();
    });

    test("compose: with reduced motion the stamp only fades", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`/design/${d}/compose`);
      await page.getByRole("button", { name: "Stamp" }).click();
      const stamped = page.getByRole("list", { name: "Just stamped" });
      expect(
        await stamped.locator(".stamp").evaluate((el) => getComputedStyle(el).animationName),
      ).toBe("dz-fade");
      expect(
        await stamped.locator(".thought").evaluate((el) => getComputedStyle(el).animationName),
      ).toBe("dz-fade");
    });

    test("sketch: a drawing in progress and its tools", async ({ page }) => {
      await page.goto(`/design/${d}/sketch`);
      await expect(page.getByRole("img", { name: /A drawing in progress/ })).toBeVisible();
      await expect(
        page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("button"),
      ).toHaveCount(11);
    });

    test("search: results by year, with the matches swiped", async ({ page }) => {
      await page.goto(`/design/${d}/search`);
      await expect(page.getByText(/thoughts mention “rain”/)).toBeVisible();
      await expect(page.locator("mark.swiped").first()).toHaveText(/rain/i);
      await page.getByLabel("Search your thoughts").fill("heron");
      await expect(page.getByText(/thoughts mention “heron”/)).toBeVisible();
      await expect(page.locator("mark.swiped").first()).toHaveText(/heron/i);
    });

    test("places: a pencil map with the cities of the archive", async ({ page }) => {
      await page.goto(`/design/${d}/places`);
      const map = page.getByRole("img", { name: /A map of where/ });
      await expect(map.locator(".map-pin")).not.toHaveCount(0);
      await expect(map.getByText("Kyoto")).toBeVisible();
      await expect(page.locator(".place-list li")).toHaveCount(8);
    });

    test("almanac: the year book of last year", async ({ page }) => {
      await page.goto(`/design/${d}/almanac`);
      await expect(page.getByRole("img", { name: "2025" })).toBeVisible();
      await expect(page.locator(".year-count")).toHaveText(/thoughts · .* words · .* places/);
      await expect(page.locator(".months figure")).toHaveCount(12);
      await expect(page.getByRole("heading", { name: "The busiest day" })).toBeVisible();
    });

    test("lock: a keypad, and no thought on the page", async ({ page }) => {
      await page.goto(`/design/${d}/lock`);
      await page.getByRole("button", { name: "4" }).click();
      await page.getByRole("button", { name: "2" }).click();
      await expect(page.getByRole("status")).toHaveAccessibleName("two of six digits entered");
      await page.getByRole("button", { name: "Delete" }).click();
      await expect(page.getByRole("status")).toHaveAccessibleName("one of six digits entered");
      await expect(page.locator(".thought")).toHaveCount(0);
      await expect(page.getByRole("navigation")).toHaveCount(0);
    });

    test("night: the feed on black paper", async ({ page }) => {
      await page.goto(`/design/${d}/night`);
      await expect(page.locator('.dz[data-theme="night"]')).toBeVisible();
      await expect(page.locator(".thought").first()).toBeVisible();
      const paper = await page
        .locator(".book")
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      const [r, g, b] = paper.match(/\d+/g)!.map(Number) as [number, number, number];
      expect(r + g + b).toBeLessThan(150);
    });

    test("type: the three faces of the direction", async ({ page }) => {
      await page.goto(`/design/${d}/type`);
      await expect(page.getByRole("heading", { level: 2 })).toHaveCount(4);
      await expect(page.locator(".stamp")).toHaveCount(3);
    });
  });
}
