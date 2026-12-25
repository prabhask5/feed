// The press (spec 23): every movement plays to its end in every browser, leaves nothing behind,
// gives way to the next one, and is not there for those who ask for less motion.
import { type Page } from "@playwright/test";
import { expect, test } from "./support/fixtures.ts";

/** Every movement, and the sheet it ends on. */
const MOVEMENTS = {
  "Print it": "Write",
  "The headline fits itself": "Write",
  "Write to today’s paper": "Write",
  "A story opens and closes": "The paper",
  "Front page to back page": "The paper",
  "The paper goes on the pile": "The paper",
  "Yesterday’s paper": "The paper",
  "A page covers another": "Papers",
  "Night spreads from the moon": "The paper",
  "A paper": "The paper",
  "The papers": "Papers",
  "The back page": "The back page",
  "An empty page, then the first thought": "The paper",
} as const;

const stage = (page: Page) => page.locator(".stage");
const press = (page: Page, name: string) =>
  page.locator(".motions").getByRole("button", { name, exact: true }).click();
/** The sheet on show. The stage is inert, so it is found by its label and not by its role. */
const onShow = (page: Page) => stage(page).locator("> .view:visible");

async function atRest(page: Page, label: string): Promise<void> {
  await expect(stage(page)).not.toHaveAttribute("data-playing", /./, { timeout: 20_000 });
  await expect(onShow(page)).toHaveCount(1);
  await expect(onShow(page)).toHaveAttribute("aria-label", label);
  // No copy is left in the air or on the stage, no roller, and nothing half hidden.
  const left = await stage(page).evaluate((root) => ({
    copies: root.querySelectorAll("[data-air] > *, .roller, .blind").length,
    sheets: root.querySelectorAll(":scope > .view").length,
    styled: [...root.querySelectorAll<HTMLElement>(".view, .printed")]
      .filter((sheet) => sheet.style.visibility || sheet.style.clipPath || sheet.style.zIndex)
      .map((sheet) => sheet.className),
  }));
  expect(left).toEqual({ copies: 0, sheets: 5, styled: [] });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/design/press");
  await expect(stage(page)).toHaveAttribute("data-ready", "true");
});

test("each movement ends where it should and leaves nothing behind", async ({ page }) => {
  test.setTimeout(150_000);
  for (const [name, label] of Object.entries(MOVEMENTS)) {
    await test.step(name, async () => {
      await press(page, name);
      await expect(stage(page)).toHaveAttribute("data-playing", /./);
      await atRest(page, label);
    });
  }
});

test("a printed thought is on today's paper, and the page is blank again", async ({ page }) => {
  await press(page, "Print it");
  await atRest(page, "Write");
  await expect(stage(page).locator("textarea")).toHaveValue("");
  await expect(stage(page).locator(".wheel")).toHaveText("6");
  await expect(stage(page).locator("[data-view=paper] .lead .headline")).toHaveText(
    "Every song sounds better when you’re the one who found it.",
  );
});

test("what is pressed during a movement does not wait for it", async ({ page }) => {
  const names = Object.keys(MOVEMENTS) as (keyof typeof MOVEMENTS)[];
  for (const [i, name] of names.entries()) {
    await press(page, name);
    // At another moment of each: in the air, under the roller, while something is read.
    await page.waitForTimeout(650 + ((i * 137) % 500));
  }
  await press(page, "Front page to back page");
  await atRest(page, "The paper");
});

test("while a page is read its shape is there, and it says that it is busy", async ({ page }) => {
  await press(page, "A paper");
  const paper = stage(page).locator("[data-view=paper]");
  await expect(paper.locator(".roller.dry")).toBeVisible();
  await expect(paper).toHaveAttribute("aria-busy", "true");
  expect(await paper.locator(".blind i").count()).toBeGreaterThan(10);
  await atRest(page, "The paper");
  await expect(paper).not.toHaveAttribute("aria-busy", "true");
  await expect(paper.locator(".lead .headline")).toHaveText(/^The moon looks/);
});

test("night is by night, on whatever the device says", async ({ page }) => {
  const colour = () =>
    stage(page)
      .locator("[data-view=paper]")
      .evaluate((sheet) => getComputedStyle(sheet).backgroundColor);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    expect(await colour()).toBe("rgb(243, 201, 189)");
  }
  await press(page, "Night spreads from the moon");
  await expect(stage(page)).toHaveAttribute("data-theme", "night");
  expect(await colour()).toBe("rgb(34, 25, 34)");
  await atRest(page, "The paper");
  expect(await colour()).toBe("rgb(243, 201, 189)");
});

test("with reduced motion the pages change at once, with no press", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => {
    const seen = window as unknown as { moved: number };
    seen.moved = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      seen.moved++;
      return animate.apply(this, args);
    };
  });
  for (const [name, label] of Object.entries(MOVEMENTS)) {
    await press(page, name);
    await atRest(page, label);
  }
  expect(await page.evaluate(() => (window as unknown as { moved: number }).moved)).toBe(0);
  expect(
    await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === "running").length,
    ),
  ).toBe(0);
});

test("the specimen has every paper, size, picture and empty page", async ({ page }) => {
  await expect(page.locator(".swatch")).toHaveCount(14);
  await expect(page.locator(".sizes .headline")).toHaveCount(4);
  await expect(page.locator(".pictures canvas")).toHaveCount(20);
  await expect(page.locator(".nothings svg")).toHaveCount(4);
  // Every picture is inked, each in a task of its own: none stays one flat colour.
  const flat = () =>
    page.locator(".pictures canvas").evaluateAll(
      (all) =>
        (all as HTMLCanvasElement[]).filter((canvas) => {
          const { data } = (canvas.getContext("2d") as CanvasRenderingContext2D).getImageData(
            0,
            0,
            canvas.width,
            canvas.height,
          );
          const pixels = new Uint32Array(data.buffer);
          return pixels.every((pixel) => pixel === pixels[0]);
        }).length,
    );
  await expect.poll(flat).toBe(0);
});
