// Nothing here is ever zoomed by a finger, and a phone shows the app upright only. From the Home Screen it begins without a flash.
import { onSign } from "../support/app.ts";
import { expect, test } from "./support/fixtures.ts";

const PAGES = ["/demo", "/demo/paper", "/demo/settings"];

test("no finger zooms, wherever it lands", async ({ page, request }) => {
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.locator(".stage")).toHaveAttribute("data-sync", "done");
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

test("a phone on its side is asked to be turned", async ({ context }) => {
  test.slow();
  // (Not the test's own page: turning it moves everything on it, which is no fault here.)
  const page = await context.newPage();
  const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  await page.goto("/demo");
  await expect(page.locator(".press").first()).toBeVisible();
  // What it says, where it lies over all of the page, and the page takes nothing.
  const cover = (of = page) =>
    of.evaluate(() => {
      // (What is inert is not found at a point, seen or not.)
      const { inert } = document.body;
      document.body.inert = false;
      const isOver = [0.02, 0.25, 0.5, 0.75, 0.98].every(
        (n) => document.elementFromPoint(innerWidth * n, innerHeight * n) === document.body,
      );
      document.body.inert = inert;
      const { content, opacity, inset, borderTopWidth, backgroundColor } = getComputedStyle(
        document.body,
        "::after",
      );
      const is = [opacity, inset, borderTopWidth, /^rgb\(/.test(backgroundColor)].join(" ");
      return isOver && inert && is === "1 0px 0px true" && content;
    });
  expect(await cover()).toBe(false);
  for (const [width, height] of [
    [568, 320],
    [874, 402],
    [956, 440],
  ] as const) {
    await page.setViewportSize({ width, height });
    // (A computer's window may be as low as it likes.)
    await expect.poll(() => cover()).toBe(touch ? '"Turn your phone upright"' : false);
  }
  if (!touch) return;

  // Turned while one writes: what is typed meanwhile goes nowhere, and the page is as it was.
  await page.setViewportSize({ width: 402, height: 874 });
  const field = page.getByRole("textbox", { name: "Your thought" });
  await field.fill("Seen");
  await page.setViewportSize({ width: 874, height: 402 });
  await expect.poll(() => cover()).toBe('"Turn your phone upright"');
  await page.keyboard.type(" and unseen");
  await page.setViewportSize({ width: 402, height: 874 });
  await expect.poll(() => cover()).toBe(false);
  await expect(field).toHaveValue("Seen");
  await expect(field).toBeFocused();
  await page.keyboard.type(", and seen again");
  await expect(field).toHaveValue("Seen, and seen again");

  // Opened on its side and turned, the page has its cursor as it always has.
  const turned = await context.newPage();
  await turned.setViewportSize({ width: 874, height: 402 });
  await turned.goto("/demo");
  await expect.poll(() => cover(turned)).toBe('"Turn your phone upright"');
  await expect(turned.locator(".stage")).toHaveAttribute("data-sync", "done");
  await turned.setViewportSize({ width: 402, height: 874 });
  await expect(turned.getByRole("textbox", { name: "Your thought" })).toBeFocused();

  // And during a journey, whose title is drawn in the same place: with it, and once it has gone.
  const other = await context.newPage();
  await other.goto("/demo");
  await onSign(other, "Journeys");
  await other.getByRole("region", { name: "Journeys" }).locator(".demo-journey").first().click();
  await expect(other.locator("html[data-card]")).toBeAttached();
  await other.setViewportSize({ width: 874, height: 402 });
  await expect.poll(() => cover(other)).toBe('"Turn your phone upright"');
  await expect(other.locator('html[data-card="goes"]')).toBeAttached({
    timeout: 45_000,
  });
  await expect.poll(() => cover(other)).toBe('"Turn your phone upright"');
  // Once it has faded out and the phone is turned back, it is not seen a second time.
  await other.waitForTimeout(600);
  await other.evaluate(() => {
    const most = { title: 0 };
    Object.assign(window, { most });
    const look = () => {
      const { opacity, zIndex } = getComputedStyle(document.body, "::before");
      // (The title's own place: the cover lies far above it.)
      if (zIndex === "20") most.title = Math.max(most.title, Number(opacity));
      requestAnimationFrame(look);
    };
    look();
  });
  await other.setViewportSize({ width: 402, height: 874 });
  await expect.poll(() => cover(other)).toBe(false);
  await other.waitForTimeout(500);
  expect(await other.evaluate(() => (window as unknown as { most: object }).most)).toEqual({
    title: 0,
  });

  // The passcode is listened for on the whole page: a keyboard does not type it unseen either.
  const lock = await context.newPage();
  await lock.goto("/demo/signin");
  const squares = lock.locator(".lock-sheet .slots");
  await expect(squares).toHaveAccessibleName("0 of 6 digits");
  await lock.keyboard.type("1");
  await expect(squares).toHaveAccessibleName("1 of 6 digits");
  await lock.setViewportSize({ width: 874, height: 402 });
  await expect.poll(() => cover(lock)).toBe('"Turn your phone upright"');
  await lock.keyboard.type("23");
  await lock.setViewportSize({ width: 402, height: 874 });
  await expect.poll(() => cover(lock)).toBe(false);
  await expect(squares).toHaveAccessibleName("1 of 6 digits");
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
  // Nothing of the page in the first frame, and from then on never less than before. (WebKit's clock may
  // be a hundredth behind from one frame to the next.)
  expect(seen[0]).toEqual({ ground: "", page: 0 });
  expect(seen.filter(({ page }, n) => page < (seen[n - 1]?.page ?? 0) - 0.03)).toEqual([]);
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
