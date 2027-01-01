// Nothing here is ever zoomed by a finger, and a phone shows the app upright only. From the Home Screen it begins without a flash.
import { onSign } from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

const PAGES = ["/demo", "/demo/paper", "/demo/settings"];

test("no finger zooms, wherever it lands", async ({ page, request }) => {
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator(".press").first()).toBeVisible();
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /maximum-scale=1, user-scalable=no/,
    );
    // Two taps zoom under `auto`, and two fingers under `manipulation`.
    const zooms = await page.evaluate(() =>
      [document.documentElement, ...document.body.querySelectorAll("*")]
        .filter((el) => !/^(none|pan-x|pan-y|pan-x pan-y)$/.test(getComputedStyle(el).touchAction))
        .map((el) => `${el.tagName}.${el.getAttribute("class") ?? ""}`),
    );
    expect(zooms, path).toEqual([]);
  }
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  const answer = await request.get(new URL(manifest ?? "", page.url()).href);
  expect((await answer.json()).orientation).toBe("portrait");
});

test("a phone on its side is asked to be turned", async ({ page, context }) => {
  const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  await page.goto("/demo");
  await expect(page.locator(".press").first()).toBeVisible();
  // What it says, where nothing of the page under it can be pressed and all of it is covered.
  const cover = (of = page) =>
    of.evaluate(() => {
      const nothing = [0.02, 0.25, 0.5, 0.75, 0.98].every(
        (n) => !document.elementFromPoint(innerWidth * n, innerHeight * n)?.closest(".stage *"),
      );
      const { content, opacity, inset, borderTopWidth, backgroundColor } = getComputedStyle(
        document.body,
        "::after",
      );
      const is = [opacity, inset, borderTopWidth, /^rgb\(/.test(backgroundColor)].join(" ");
      return nothing && is === "1 0px 0px true" && content;
    });
  expect(await cover()).toBe(false);
  for (const [width, height] of [
    [568, 320],
    [874, 402],
    [956, 440],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/demo");
    // (A computer's window may be as low as it likes.)
    await expect.poll(() => cover()).toBe(touch ? '"Turn your phone upright"' : false);
  }
  if (!touch) return;

  // Turned while one writes: what is typed meanwhile goes nowhere, and the page is as it was.
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/demo");
  const field = page.getByRole("textbox", { name: "Your thought" });
  await field.fill("Seen");
  await page.setViewportSize({ width: 874, height: 402 });
  await expect.poll(() => cover()).toBe('"Turn your phone upright"');
  await expect(page.locator("body[inert]")).toBeAttached();
  await page.keyboard.type(" and unseen");
  await page.setViewportSize({ width: 402, height: 874 });
  await expect.poll(() => cover()).toBe(false);
  await expect(field).toHaveValue("Seen");

  // And during a journey, whose title is drawn in the same place: with it, and once it has gone.
  const other = await context.newPage();
  await other.goto("/demo");
  await onSign(other, "Journeys");
  await other.getByRole("region", { name: "Journeys" }).locator(".demo-journey").first().click();
  await expect(other.locator("html[data-card]")).toBeAttached();
  await other.setViewportSize({ width: 874, height: 402 });
  await expect.poll(() => cover(other)).toBe('"Turn your phone upright"');
  await expect(other.locator('html:not([data-card]), html[data-card="goes"]')).toBeAttached({
    timeout: 20_000,
  });
  await expect.poll(() => cover(other)).toBe('"Turn your phone upright"');
});

test("from an iPhone's Home Screen the page comes up out of the launch picture's ground", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "standalone", { get: () => true });
    // What every frame shows: the ground, and how much of the page.
    const seen: { ground: string; page: number }[] = [];
    Object.assign(window, { seen });
    const look = () => {
      const part = document.querySelector("body > :not(.first, script, [hidden])");
      if (part) {
        const { display, opacity, visibility } = getComputedStyle(part);
        const hidden = display === "none" || visibility === "hidden";
        seen.push({
          ground: document.documentElement.dataset.comes ?? "gone",
          page: hidden ? 0 : Number(opacity) * Number(getComputedStyle(document.body).opacity),
        });
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto("/demo");
  await expect(page.locator("html")).not.toHaveAttribute("data-comes");
  const seen = await page.evaluate(
    () => (window as unknown as { seen: { ground: string; page: number }[] }).seen,
  );
  // Nothing of the page in the first frame, and from then on never less than before.
  expect(seen[0]).toEqual({ ground: "", page: 0 });
  expect(seen.map((frame) => frame.page)).toEqual(
    seen.map((frame) => frame.page).toSorted((a, b) => a - b),
  );
  expect(seen.at(-1)).toEqual({ ground: "gone", page: 1 });

  // Only the first page of a start has a picture before it. (On the next, WebKit never ended loading.)
  await page.goto("/demo/paper");
  await expect(page.locator(".press").first()).toBeVisible();
  const grounds = await page.evaluate(() =>
    (window as unknown as { seen: { ground: string }[] }).seen.map((frame) => frame.ground),
  );
  expect(new Set(grounds)).toEqual(new Set(["gone"]));
});

test("the ground of the start is the owner's theme, and with reduced motion nothing fades", async ({
  browser,
}) => {
  for (const [colorScheme, theme, ground] of [
    ["light", null, "rgb(233, 231, 228)"],
    ["light", "night", "rgb(29, 28, 31)"],
    ["dark", "day", "rgb(233, 231, 228)"],
  ] as const) {
    const context = await browser.newContext({ colorScheme, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.addInitScript((kept) => {
      Object.defineProperty(Navigator.prototype, "standalone", { get: () => true });
      if (kept) localStorage.setItem("fd-theme", kept);
      const seen = { ground: "", faded: 0 };
      Object.assign(window, { seen });
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...how) {
        if (this === document.body) seen.faded++;
        return animate.apply(this, how);
      };
      const look = () => {
        const { dataset } = document.documentElement;
        if (dataset.comes === "")
          seen.ground = getComputedStyle(document.documentElement).backgroundColor;
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }, theme);
    await page.goto("/demo");
    await expect(page.locator("html")).not.toHaveAttribute("data-comes");
    expect(
      await page.evaluate(() => (window as unknown as { seen: object }).seen),
      `${colorScheme}, ${theme}`,
    ).toEqual({ ground, faded: 0 });
    await context.close();
  }
});
