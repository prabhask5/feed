// The visual baselines (spec 03): the definition of the look. Every screen built so far, on
// the demo archive with the clock frozen and the fonts loaded, by day and by night, on a phone
// (WebKit) and a desktop (Chromium). Changing a baseline is a design change.
import { expect, test, type Page } from "@playwright/test";

const NOW = new Date("2026-11-30T21:30:00");

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  // Baked paper and masks are images: wait until every one in use has been decoded.
  await page.waitForTimeout(600);
}

const SCREENS: Record<string, (page: Page) => Promise<void>> = {
  // The first step of setup, on an instance nobody has set up.
  setup: async (page) => {
    await page.goto("/setup");
    await expect(page.getByRole("heading", { name: "Connect your Supabase" })).toBeVisible();
  },
  feed: async (page) => {
    await page.goto("/demo");
    await expect(page.locator(".thought").nth(2)).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Pinned" }).getByRole("button").first(),
    ).toBeVisible();
  },
  "feed-stamped": async (page) => {
    await page.goto("/demo");
    await expect(page.locator(".thought").nth(2)).toBeVisible();
    await page.getByLabel("what’s on your mind").fill("The heron was back on the weir. #walk");
    await page.getByRole("button", { name: "Stamp" }).click();
    await page
      .getByLabel("what’s on your mind")
      .fill("Lanterns coming on along the canal, one by one.");
  },
  "feed-year": async (page) => {
    await page.goto("/demo");
    await expect(page.locator(".thought").first()).toBeVisible();
    await page.getByRole("slider", { name: "Move through time" }).focus();
    await page.keyboard.press("PageDown");
    await expect(
      page.getByRole("region", { name: "The year 2025" }).locator(".year-count"),
    ).toHaveText(/thoughts$/);
  },
  "feed-calendar": async (page) => {
    await page.goto("/demo");
    await expect(page.locator(".thought").first()).toBeVisible();
    await page.getByRole("button", { name: "Jump to a date" }).click();
    await expect(page.getByRole("dialog", { name: "Jump to a date" })).toBeVisible();
  },
  sketch: async (page) => {
    await page.goto("/design/sketch");
  },
  search: async (page) => {
    await page.goto("/design/search");
    await expect(page.locator("mark.swiped").first()).toBeVisible();
  },
  places: async (page) => {
    await page.goto("/design/places");
    await expect(page.locator(".place-list li")).toHaveCount(8);
  },
  almanac: async (page) => {
    await page.goto("/design/almanac");
    await expect(page.getByRole("heading", { name: "The busiest day" })).toBeVisible();
  },
  lock: async (page) => {
    await page.goto("/design/lock");
    await page.getByRole("button", { name: "4" }).click();
    await page.getByRole("button", { name: "2" }).click();
  },
  type: async (page) => {
    await page.goto("/design/type");
  },
  // A sketch through the drawing engine: its inks by day and by night.
  drawing: async (page) => {
    await page.goto("/design/drawing");
    await expect(
      page.getByRole("img", { name: "Pencil, pen and marker in the five inks" }),
    ).toBeVisible();
  },
  // The real pad, with a line of each tool drawn on it by a pointer.
  pad: async (page) => {
    await page.goto("/design/pad");
    const sheet = page.getByRole("img", { name: /^The sketch: / });
    const tools = page.getByRole("toolbar", { name: "Drawing tools" });
    const rows: [string, string, number][] = [
      ["Graphite pencil", "graphite", 0.25],
      ["Ink pen", "ink blue", 0.5],
      ["Marker", "ochre", 0.75],
    ];
    for (const [tool, ink, y] of rows) {
      await tools.getByRole("button", { name: tool }).click();
      await tools.getByRole("button", { name: ink, exact: true }).click();
      await sheet.evaluate((canvas, fy) => {
        const box = canvas.getBoundingClientRect();
        const at = (type: string, fx: number, dy: number, pressure: number) =>
          canvas.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              pointerId: 1,
              pointerType: "pen",
              pressure,
              clientX: box.left + fx * box.width,
              clientY: box.top + (fy + dy) * box.height,
            }),
          );
        at("pointerdown", 0.12, 0, 0.2);
        for (let i = 1; i <= 40; i++)
          at("pointermove", 0.12 + i * 0.019, Math.sin(i / 5) * 0.05, 0.2 + i * 0.018);
        at("pointerup", 0.88, 0, 0);
      }, y);
    }
    await expect(sheet).toHaveAccessibleName("The sketch: 3 strokes");
  },
  // The almanac as built, on the demo's ten years: the life, and a year's book.
  life: async (page) => {
    await page.goto("/design/life");
    await expect(page.locator(".almanac[data-ready]")).toBeVisible();
    await expect(page.getByRole("heading", { name: "The first, and the latest" })).toBeVisible();
    await expect(page.locator(".almanac .thought").first()).toBeVisible();
  },
  yearbook: async (page) => {
    await page.goto("/design/yearbook");
    await expect(page.getByRole("heading", { name: "Month by month" })).toBeVisible();
  },
  // The constellation as built, on the demo's thoughts: drawn in a worker, the same each time.
  constellation: async (page) => {
    await page.goto("/design/constellation");
    await expect(page.locator(".constellation")).toHaveAttribute("data-state", "ready", {
      timeout: 30_000,
    });
    await expect(page.locator(".constellation-sheet")).toHaveAttribute("data-drawn", /\d+/);
  },
  specimen: async (page) => {
    await page.goto("/design");
    await page
      .getByRole("heading", { name: "Ornaments", exact: false })
      .first()
      .scrollIntoViewIfNeeded();
  },
};

/** The Edition's own page (spec 23), at the heading of one of its parts. */
const press = (heading: string) => async (page: Page) => {
  await page.goto("/design/press");
  await expect(page.locator(".stage")).toHaveAttribute("data-ready", "true");
  await page
    .getByRole("heading", { name: heading, exact: true })
    .evaluate((title) => title.scrollIntoView());
};
Object.assign(SCREENS, {
  "press-motion": press("Motion"),
  "press-papers": press("Papers"),
  "press-pictures": press("Pictures"),
  "press-nothing": press("Nothing yet"),
});

// Safe areas (spec 16): every screen again on the phone, by day, as on an iPhone held upright
// with its island and its home indicator: 59 points kept clear at the top, 34 at the bottom.
// A browser under test has no such areas, so the two lengths the styles read are set here.
test.describe("insets", () => {
  for (const [name, open] of Object.entries(SCREENS)) {
    test(name, async ({ page }, info) => {
      test.skip(
        info.project.name !== "visual-phone",
        "reason: a desk has no island and no home indicator",
      );
      await page.clock.setFixedTime(NOW);
      await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
      // An iPhone's island and home indicator, there from the first frame as on a phone. (Added
      // after the screen was opened, they moved a page that had already landed somewhere, and
      // whether it landed again depended on timing: \`feed-year\` was 59 px off now and then.)
      await page.addInitScript(() => {
        const add = () => {
          const style = document.createElement("style");
          style.textContent =
            ":root { --inset-top: 59px !important; --inset-bottom: 34px !important; }";
          document.head.append(style);
        };
        if (document.head) add();
        else document.addEventListener("DOMContentLoaded", add, { once: true });
      });
      await open(page);
      // The scrubber is hidden for the picture once the screen is open (a screen may use it).
      await page.addStyleTag({
        content: ".scrubber:not(:focus-visible) { visibility: hidden !important; }",
      });
      await settle(page);
      // Nothing that is written or pressed is under the island or the home indicator.
      const under = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of document.querySelectorAll("a, button, input, textarea, h1, h2")) {
          const box = el.getBoundingClientRect();
          if (box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === "hidden")
            continue;
          // Only what is in the window as it stands, and fixed to it or at the page's top.
          if (box.bottom <= 0 || box.top >= innerHeight) continue;
          // Under the island, with too little of it below to read or to press. (A ribbon may
          // hang from the top edge, so long as its usual length is clear.)
          if (box.top < 59 && box.bottom - 59 < 40 && scrollY === 0)
            out.push(
              `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 20)}" from ${Math.round(box.top)} to ${Math.round(box.bottom)}`,
            );
          const fixed =
            getComputedStyle(el.closest("nav, .tray, [class*=fixed]") ?? el).position === "fixed";
          if (fixed && box.bottom > innerHeight - 34)
            out.push(
              `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 20)}" ends ${Math.round(innerHeight - box.bottom)} from the bottom`,
            );
        }
        return out;
      });
      expect(under).toEqual([]);
      await expect(page).toHaveScreenshot(`${name}-insets.png`, { maxDiffPixelRatio: 0.002 });
    });
  }
});

for (const theme of ["day", "night"] as const) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme === "night" ? "dark" : "light" });

    for (const [name, open] of Object.entries(SCREENS)) {
      test(name, async ({ page }) => {
        await page.clock.setFixedTime(NOW);
        // The note about the Home Screen is shown once; the baselines are of every time after.
        await page.addInitScript(() => localStorage.setItem("fd-install-hint", "1"));
        await open(page);
        // The time ruler shows for a moment after the page moves; here, only when it is in use.
        await page.addStyleTag({
          content: ".scrubber:not(:focus-visible) { visibility: hidden !important; }",
        });
        await settle(page);
        await expect(page).toHaveScreenshot(`${name}-${theme}.png`, { maxDiffPixelRatio: 0.002 });
      });
    }
  });
}
