// The feed (spec 07, 08) on the demo archive: ten invented years, newest first.
import { type Thought } from "@feed/shared";
import { archive, generateDay } from "@feed/shared/seed";
import { thoughtHeight } from "@web/lib/feed/layout.ts";
import { type Page } from "@playwright/test";
import { expect, test } from "./support/fixtures.ts";

const NOW = new Date("2026-11-30T21:30:00");
const SPEC = archive("demo", "2026-11-30");

/** The same hash the app gives a thought's id. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

async function open(page: Page): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await page.goto("/demo");
  await expect(page.locator(".day").first()).toBeVisible();
}

const topDay = (page: Page) =>
  page.evaluate(() => {
    const days = [...document.querySelectorAll<HTMLElement>(".days [data-day]")];
    const top = days.find((el) => el.getBoundingClientRect().bottom > 80);
    return top?.dataset.day ?? "";
  });

test("days carry their heading, that night's moon and stamped thoughts, in their own time zone", async ({
  page,
}) => {
  await open(page);
  await expect(page.getByRole("heading", { name: "Monday, the 30th of November" })).toBeVisible();
  await expect(page.getByRole("img", { name: "The moon that night" }).first()).toBeVisible();
  await expect(page.locator(".thought .stamp").first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveCount(5);
  // Every thought under a heading was written on that date, where it was written.
  const shown = await page.locator(".day").evaluateAll((days) =>
    days.map((el) => {
      const date = (el as HTMLElement).dataset.day ?? "";
      const ids = [...document.querySelectorAll(`.days .thought[data-day="${date}"]`)].map((t) =>
        t.getAttribute("data-thought"),
      );
      // A day cut off by the edge of what is in the page is left out.
      const whole =
        el.nextElementSibling !== null &&
        el.parentElement?.lastElementChild?.getAttribute("data-day") !== date;
      return { date, ids, whole };
    }),
  );
  const whole = shown.filter((day) => day.whole);
  expect(whole.length).toBeGreaterThan(0);
  for (const day of whole) {
    expect(day.ids).toEqual(
      generateDay(SPEC, day.date)
        .map((t: Thought) => t.id)
        .reverse(),
    );
  }
});

test("only the days near the window are in the page, however far it is scrolled", async ({
  page,
}) => {
  await open(page);
  const height = await page.locator(".days").evaluate((el) => el.getBoundingClientRect().height);
  expect(height).toBeGreaterThan(1_000_000);
  for (const y of [0, 40_000, 900_000]) {
    await page.evaluate((to) => scrollTo(0, to), y);
    // The window is covered: the rows in the page reach above its top and below its bottom.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const list = document.querySelector(".days")!.getBoundingClientRect();
          const box = document.querySelector(".days-window")!.getBoundingClientRect();
          return box.top <= Math.max(0, list.top) && box.bottom >= innerHeight;
        }),
      )
      .toBe(true);
    expect(await page.locator(".days-window > li").count()).toBeLessThan(80);
  }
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

test("the height worked out for a thought is the height the browser gives it", async ({ page }) => {
  await open(page);
  await page.evaluate(() => document.fonts.ready);
  const width = await page.locator(".days").evaluate((el) => el.clientWidth);
  const drawn = await page.locator(".days .thought").evaluateAll((els) =>
    els.map((el) => ({
      id: el.getAttribute("data-thought") ?? "",
      date: el.getAttribute("data-day") ?? "",
      height: el.getBoundingClientRect().height,
    })),
  );
  expect(drawn.length).toBeGreaterThan(2);
  let lines = 0;
  for (const row of drawn) {
    const thought = generateDay(SPEC, row.date).find((t: Thought) => t.id === row.id)!;
    const estimate = thoughtHeight(thought, hash(thought.id), width);
    // Within a line of text: kerning is the only thing the table does not know.
    expect(Math.abs(estimate - row.height), thought.body).toBeLessThanOrEqual(27);
    lines += Math.abs(estimate - row.height) / 27;
  }
  // And exact for most.
  expect(lines / drawn.length).toBeLessThan(0.34);
});

test("a thought looks the same on every visit", async ({ page, browser }) => {
  const look = (p: Page) =>
    p
      .locator(".thought")
      .evaluateAll((els) =>
        els
          .slice(0, 6)
          .map(
            (el) =>
              `${el.getAttribute("data-thought")}|${el.querySelectorAll(".margin-doodle path").length}|${el.querySelector(".mark path")?.getAttribute("d")}`,
          ),
      );
  await open(page);
  await expect(page.locator(".thought").nth(2)).toBeAttached();
  const first = await look(page);
  const other = await (await browser.newContext()).newPage();
  await open(other);
  await expect(other.locator(".thought").nth(2)).toBeAttached();
  expect(await look(other)).toEqual(first);
  await other.context().close();
});

test("the time ruler moves through the years and names the month under it", async ({ page }) => {
  await open(page);
  const ruler = page.getByRole("slider", { name: "Move through time" });
  await ruler.focus();
  await expect(ruler).toHaveAttribute("aria-valuetext", "November 2026");
  await page.keyboard.press("End");
  // The end of the feed: its first winter.
  await expect(ruler).toHaveAttribute("aria-valuetext", /((November|December) 2016|January 2017)$/);
  await expect.poll(async () => (await topDay(page)).slice(0, 4)).toMatch(/201[67]/);
  await page.keyboard.press("Home");
  await expect(ruler).toHaveAttribute("aria-valuetext", "November 2026");

  // Dragged to the middle of the ruler, the feed is in the middle of the ten years.
  await ruler.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const at = (type: string, y: number) =>
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 7,
          clientX: box.left + 10,
          clientY: box.top + y,
        }),
      );
    at("pointerdown", 4);
    at("pointermove", box.height / 4);
    at("pointermove", box.height / 2);
    at("pointerup", box.height / 2);
  });
  await expect.poll(() => topDay(page)).not.toBe("");
  const year = Number((await topDay(page)).slice(0, 4));
  expect(year).toBeGreaterThanOrEqual(2020);
  expect(year).toBeLessThanOrEqual(2023);
  await expect(ruler).toHaveAttribute("aria-valuetext", new RegExp(`${year}$`));
});

test("Page Down on the ruler opens the title page of a year", async ({ page }) => {
  await open(page);
  await page.getByRole("slider", { name: "Move through time" }).focus();
  await page.keyboard.press("PageDown");
  const title = page.getByRole("region", { name: "The year 2025" });
  await expect(title).toBeVisible();
  await expect(title.getByRole("img", { name: "2025" })).toBeVisible();
  await expect(title.locator(".year-count")).toHaveText(/thoughts$/);
  await expect(title.locator("blockquote")).toHaveCount(2);
  expect(await title.evaluate((el) => el.classList.contains("turned"))).toBe(true);
});

test("months are ruled off and long silences are marked", async ({ page }) => {
  await open(page);
  // Both are somewhere in the first years of the demo archive; look until each has been seen.
  const seen = { month: "", gap: "" };
  for (let y = 0; y < 900_000 && !(seen.month && seen.gap); y += 1500) {
    await page.evaluate((to) => scrollTo(0, to), y);
    await page.waitForTimeout(30);
    const text = (selector: string) =>
      page.evaluate((s) => document.querySelector(s)?.textContent ?? "", selector);
    seen.month ||= await text(".month");
    seen.gap ||= await text(".gap");
  }
  expect(seen.month).toMatch(/^[A-Z][a-z]+$/);
  expect(seen.gap).toMatch(/quiet days$/);
});

test("jump to a date goes to that day, or to the nearest day with thoughts", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Jump to a date" }).click();
  const calendar = page.getByRole("dialog", { name: "Jump to a date" });
  await expect(calendar.getByRole("heading")).toHaveText("November 2026");
  await calendar.getByRole("button", { name: "A year earlier" }).click();
  await calendar.getByRole("button", { name: "A month earlier" }).click();
  await expect(calendar.getByRole("heading")).toHaveText("October 2025");
  await calendar.getByRole("button", { name: /the 14th of October/ }).click();
  await expect(calendar).toBeHidden();
  await expect
    .poll(
      async () => Math.abs(Date.parse(await topDay(page)) - Date.parse("2025-10-14")) / 86_400_000,
    )
    .toBeLessThanOrEqual(8);
});

test("the pinned strip jumps to the pinned thought's day, and the ribbon comes back to today", async ({
  page,
}) => {
  await open(page);
  const note = page.getByRole("region", { name: "Pinned" }).getByRole("button").first();
  await expect(note).toBeVisible();
  await note.click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000);
  await page.getByRole("button", { name: "Back to today" }).click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test("the cursor is ready, and a stamp adds the thought and keeps the cursor", async ({ page }) => {
  await open(page);
  const field = page.getByLabel("what’s on your mind");
  await expect(field).toBeFocused();
  await field.fill("A paper boat in the gutter, still going. #walk");
  await page.getByRole("button", { name: "Stamp" }).click();
  await expect(
    page.getByRole("list", { name: "Just stamped" }).getByText(/paper boat/),
  ).toBeVisible();
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
});

test("with reduced motion the stamp and the turning page only fade", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.getByLabel("what’s on your mind").fill("Soup weather.");
  await page.getByRole("button", { name: "Stamp" }).click();
  const stamped = page.getByRole("list", { name: "Just stamped" });
  expect(await stamped.locator(".stamp").evaluate((el) => getComputedStyle(el).animationName)).toBe(
    "fade",
  );
  expect(
    await stamped.locator(".thought").evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("fade");
  await page.getByRole("slider", { name: "Move through time" }).focus();
  await page.keyboard.press("PageDown");
  const title = page.getByRole("region", { name: "The year 2025" });
  expect(await title.evaluate((el) => getComputedStyle(el).animationName)).toBe("fade");
});

test("by night the page is black paper, as the system asks", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page);
  const paper = await page.locator(".book").evaluate((el) => getComputedStyle(el).backgroundColor);
  const [r, g, b] = paper.match(/\d+/g)!.map(Number) as [number, number, number];
  expect(r + g + b).toBeLessThan(150);
  await expect(page.locator(".thought").first()).toBeVisible();
});

test("the tool tray leads from the feed to the other screens", async ({ page }) => {
  await open(page);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Search" })
    .click();
  await expect(page).toHaveURL(/\/design\/search$/);
  await expect(page.getByLabel("Search your thoughts")).toBeVisible();
});
