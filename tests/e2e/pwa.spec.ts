// The app as an app (spec 16): installable, and open with no network after one visit.
import { readFileSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { ensureSetup, signIn } from "../support/journal.ts";
import {
  field,
  inStep,
  offline,
  open,
  sheet,
  slip,
  still,
  toSettings,
  workerReady,
} from "../support/app.ts";
import { fromRoot } from "../support/paths.ts";
import { expect, test } from "./support/fixtures.ts";

test("the page says it is an app: a manifest, icons, launch images, the paper's colour", async ({
  page,
  request,
}) => {
  await page.goto("/demo");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href!)).json();
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons)
    expect((await request.get(icon.src)).status(), icon.src).toBe(200);
  expect(await page.locator('link[rel="apple-touch-startup-image"]').count()).toBe(32);
  // (Without it iOS asks for none of them.)
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
    "content",
    "yes",
  );
  expect(await page.locator('link[rel="apple-touch-icon"]').count()).toBe(1);
  // The tab has a drawing for the day and one for the night.
  const tabs = await page
    .locator('link[rel="icon"]')
    .evaluateAll((all) =>
      all.map((each) => [each.getAttribute("media"), each.getAttribute("href")]),
    );
  expect(tabs).toEqual([
    ["(prefers-color-scheme: light)", "/demo/icons/edition-tab-day.png"],
    ["(prefers-color-scheme: dark)", "/demo/icons/edition-tab-night.png"],
  ]);
  for (const [, file] of tabs) expect((await request.get(file as string)).status()).toBe(200);
  expect(await page.locator('meta[name="theme-color"]').count()).toBe(2);
  expect(await page.locator('meta[name="viewport"]').getAttribute("content")).toContain(
    "viewport-fit=cover",
  );
});

test("nothing written or pressed is under an iPhone's insets", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, "a computer has none");
  // What `env(safe-area-inset-*)` says on an iPhone with an island, before the page is drawn.
  await page.addInitScript(() => {
    const style = document.createElement("style");
    style.textContent = ".press.press { --inset-top: 59px; --inset-bottom: 34px }";
    new MutationObserver((_, watching) => {
      if (!document.head) return;
      document.head.append(style);
      watching.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  for (const path of ["/demo", "/demo/paper", "/demo/papers", "/demo/back", "/demo/settings"]) {
    await page.goto(path);
    // It comes in from above, a moment after the page.
    await expect(page.locator(".demo-slip")).toBeVisible();
    await still(page);
    const found = await page.evaluate(() => {
      const shown = (element: Element) =>
        element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      const things = [...document.querySelectorAll(".stage button, .stage h1, .stage h2")];
      const boxes = things.filter(shown).map((each) => ({
        words: each.textContent,
        barred: each.closest(".bar, .write-sheet") !== null,
        box: each.getBoundingClientRect(),
      }));
      return boxes
        .filter(({ box }) => box.width > 0 && box.bottom > 0 && box.top < innerHeight)
        .filter(({ box, barred }) => box.top < 59 || (barred && box.bottom > innerHeight - 34))
        .map(({ words }) => words);
    });
    expect(found, path).toEqual([]);
  }
});

test("the strip behind an iPhone's clock is always the colour of the page", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, "a computer has none");
  // iOS paints it as `body` is, for as long as nothing `fixed` lies at the top of the page: that it
  // would take once and keep, and a page that got dark would have a light strip over it.
  await page.goto("/demo/settings");
  await still(page);
  const colours = () =>
    page.evaluate(() => {
      const [stage, view] = [".stage", ".view:not([hidden])"].map(
        (each) => document.querySelector(each) as Element,
      );
      return {
        body: getComputedStyle(document.body).backgroundColor,
        page: getComputedStyle(view as Element).backgroundColor,
        position: getComputedStyle(stage as Element).position,
      };
    });
  const day = await colours();
  expect(day.body).toBe(day.page);
  expect(day.position).not.toBe("fixed");
  await page.getByRole("switch", { name: "Night edition" }).click();
  await expect.poll(async () => (await colours()).page).not.toBe(day.page);
  await still(page);
  const night = await colours();
  expect(night.body).toBe(night.page);
});

test("on an iPhone's Home Screen nothing stands in the soft edge under its clock", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, "a computer has none");
  // As Safari says it of an app on a Home Screen, before the page is drawn.
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true }),
  );
  const highest = () =>
    page.evaluate(() => {
      const tops: number[] = [];
      const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (texts.nextNode()) {
        const parent = texts.currentNode.parentElement;
        if (!texts.currentNode.textContent?.trim() || !parent?.checkVisibility()) continue;
        if (parent.closest(".only-read, script, style, noscript, [aria-hidden]")) continue;
        range.selectNodeContents(texts.currentNode);
        const box = range.getBoundingClientRect();
        if (box.height > 0 && box.right > 0 && box.left < innerWidth) tops.push(box.top);
      }
      return Math.min(...tops);
    });
  for (const [address, bare] of [
    ["/demo", false],
    ["/demo", true],
    ["/demo/paper", true],
    ["/demo/papers", true],
    ["/demo/back", true],
    ["/demo/settings", true],
  ] as const) {
    if (bare) await page.addInitScript(() => sessionStorage.setItem("fd-demo", "bare"));
    await page.goto(address);
    await still(page);
    // (What comes in from above passes through it.)
    await expect
      .poll(highest, { message: `${address}${bare ? ", as the app" : ""}` })
      .toBeGreaterThanOrEqual(33);
  }
});

test("a page of the demo is the live one to the point, and its dot covers nothing", async ({
  page,
}) => {
  test.slow();
  /** Where everything of the app is: as it is, and without anything of the demo's, which is live. */
  const both = () =>
    page.evaluate(() => {
      const all = () =>
        [...document.querySelectorAll(".stage, .stage *")]
          .filter((each) => !each.closest(".demo-slip"))
          .filter((each) => each.checkVisibility({ visibilityProperty: true }))
          .map((each) => {
            const { x, y, width, height } = each.getBoundingClientRect();
            const { fontSize, padding } = getComputedStyle(each);
            return `${each.tagName} ${[x, y, width, height].map(Math.round).join(" ")} ${fontSize} ${padding}`;
          });
      // (In one go, with nothing moving: what comes to a page later comes to neither.)
      for (const each of document.getAnimations())
        if (each.effect?.getComputedTiming().iterations === Infinity) each.cancel();
        else each.finish();
      const demo = all();
      delete document.documentElement.dataset.demo;
      document.querySelector(".demo-slip")!.remove();
      return [demo, all()] as const;
    });
  for (const home of [false, true]) {
    // As Safari says it of an app on a Home Screen, before the page is drawn.
    if (home)
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "standalone", { value: true, configurable: true }),
      );
    for (const path of ["", "/paper", "/papers", "/back", "/settings", "/settings/devices"]) {
      const what = `/demo${path}${home ? " on the Home Screen" : ""}`;
      await page.goto(`/demo${path}`);
      await expect(page.locator(".demo-slip")).toBeVisible();
      await still(page);
      await expect(page.locator(".stage")).toHaveAttribute("data-sync", "done");
      await expect(
        page
          .locator(
            ".stage > .view .top:visible, .stage > .view h1:visible, .stage > .view h2:visible",
          )
          .first(),
      ).toBeVisible();
      const under = await page.evaluate(() => {
        const dot = document.querySelector(".demo-dot")!.getBoundingClientRect();
        const range = document.createRange();
        const found: (string | null)[] = [];
        const meets = (box: DOMRect) =>
          box.width > 0 &&
          box.right > dot.left + 0.5 &&
          box.top < dot.bottom &&
          box.bottom > dot.top;
        const texts = document.createTreeWalker(
          document.querySelector(".stage")!,
          NodeFilter.SHOW_TEXT,
        );
        while (texts.nextNode()) {
          const { parentElement: parent, textContent } = texts.currentNode;
          range.selectNodeContents(texts.currentNode);
          if (parent!.closest(".demo-slip, .only-read, [aria-hidden]")) continue;
          const isSeen = parent!.checkVisibility({
            visibilityProperty: true,
            opacityProperty: true,
          });
          if (isSeen && meets(range.getBoundingClientRect())) found.push(textContent);
        }
        for (const each of document.querySelectorAll(
          ".stage :is(button, a, input):not(.demo-slip *)",
        ))
          if (
            each.checkVisibility({ visibilityProperty: true }) &&
            meets(each.getBoundingClientRect())
          )
            found.push(each.textContent);
        return found;
      });
      expect(under, `${what}: under the dot`).toEqual([]);
      const [demo, live] = await both();
      expect(demo.length, what).toBeGreaterThan(10);
      expect(demo, what).toEqual(live);
    }
  }
});

/** The phone's appearance, as a page is told of it; `window.appear(dark)` changes it. */
const appearance = () => {
  const real = matchMedia;
  const told = new EventTarget() as EventTarget & { matches: boolean };
  told.matches = false;
  window.matchMedia = (query) =>
    query === "(prefers-color-scheme: dark)" ? (told as MediaQueryList) : real.call(window, query);
  Object.assign(window, {
    appear: (dark: boolean, silently = false) => {
      told.matches = dark;
      if (!silently) told.dispatchEvent(new Event("change"));
    },
  });
};
declare const appear: (dark: boolean, silently?: boolean) => void;

test("a phone that is dark for a moment only is not taken for a dark one", async ({ page }) => {
  // iOS has an app in both, one right after the other, for the picture in its app switcher.
  await page.addInitScript(appearance);
  await page.goto("/demo");
  // (While it starts it takes on what the phone has at once, and nothing spreads.)
  await expect(page.locator(".stage")).toHaveAttribute("data-sync", "done");
  await still(page);
  const becomes = await page.evaluate(async () => {
    const stage = document.querySelector<HTMLElement>(".stage")!;
    /** Once the page has changed so that this is true. (Other things on it change as well.) */
    const until = (is: () => boolean, options: MutationObserverInit) =>
      new Promise<void>((done) =>
        new MutationObserver((_, watching) => {
          if (!is()) return;
          watching.disconnect();
          done();
        }).observe(stage, { ...options, subtree: true }),
      );
    const spreads = until(() => stage.querySelector(".over") !== null, { childList: true });
    appear(true);
    await spreads;
    // The night has begun to spread over the page when the day is back.
    const changed = until(() => true, { attributes: true, attributeFilter: ["data-theme"] });
    appear(false);
    await changed;
    return [stage.dataset.theme, document.body.dataset.theme];
  });
  // (The body is what is seen under the page and behind the clock.)
  expect(becomes).toEqual(["day", "day"]);
  await still(page);
  await expect(page.locator(".stage")).toHaveAttribute("data-theme", "day");
});

test("a page that is seen again looks as the phone does by then, from its first frame", async ({
  page,
}) => {
  await page.addInitScript(appearance);
  await page.goto("/demo");
  await still(page);
  const [before, after] = await page.evaluate(() => {
    const stage = document.querySelector<HTMLElement>(".stage")!;
    const was = stage.dataset.theme;
    // It changed while nothing ran here, and did not tell of it.
    appear(true, true);
    document.dispatchEvent(new Event("visibilitychange"));
    return [was, stage.dataset.theme];
  });
  expect([before, after]).toEqual(["day", "night"]);
});

test("a keyboard over the page leaves the words and the key that prints them in sight", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, "a computer's keyboard covers nothing");
  await page.goto("/demo");
  await still(page);
  await field(page).fill("The kettle sounds like rain if you do not look at it.");
  const top = () => field(page).evaluate((each) => each.getBoundingClientRect().top);
  const before = await top();
  // No browser under test has a keyboard to raise. It is played the way a phone tells of one:
  // less of the page can be seen, and the page itself is as tall as it was.
  const covered = async (height: number) => {
    await page.evaluate((left) => {
      Object.defineProperty(visualViewport!, "height", {
        value: innerHeight - left,
        configurable: true,
      });
      visualViewport!.dispatchEvent(new Event("resize"));
    }, height);
  };
  await covered(330);
  const seen = await page.evaluate(() => innerHeight - 330);
  const key = page.getByRole("button", { name: "Print it" });
  await expect
    .poll(
      async () => ((await key.boundingBox())?.y ?? 0) + ((await key.boundingBox())?.height ?? 0),
    )
    .toBeLessThanOrEqual(seen);
  expect(await top()).toBe(before);
  await covered(0);
  await expect.poll(async () => (await key.boundingBox())?.y ?? 0).toBeGreaterThan(seen);
  expect(await top()).toBe(before);
});

test("the page is where the phone looks when it moves its view for a keyboard", async ({
  page: watched,
}) => {
  test.skip((watched.viewportSize()?.width ?? 0) >= 900, "a computer's keyboard covers nothing");
  // (A page of its own: making room for a keyboard is a shift, and is meant.)
  const page = await watched.context().newPage();
  await page.goto("/demo");
  await still(page);
  await field(page).focus();
  // An iPhone brings the field to the middle of what its keyboard leaves, and says so.
  const looks = (left: number, down: number) =>
    page.evaluate(
      ([height, top]) => {
        const says = { height: innerHeight - height!, pageTop: top, offsetTop: top };
        for (const [name, value] of Object.entries(says))
          Object.defineProperty(visualViewport!, name, { value, configurable: true });
        visualViewport!.dispatchEvent(new Event("scroll"));
      },
      [left, down],
    );
  const top = () =>
    page.evaluate(() => document.querySelector(".stage")!.getBoundingClientRect().top);
  for (const [left, down] of [
    [330, 20],
    [330, 0],
    [330, 20],
    [0, 0],
  ] as const) {
    await looks(left, down);
    await expect.poll(top).toBe(down);
  }
});

test("opened with no signal it says so, and the small sign for it comes only when that has gone", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const it = window as unknown as { early: number };
    it.early = 0;
    new MutationObserver(() => {
      if (document.querySelector(".no-signal") && !document.querySelector(".slip")) it.early++;
    }).observe(document, { childList: true, subtree: true });
  });
  await open(page);
  await workerReady(page);
  await inStep(page);
  await offline(page, true);
  await page.reload();
  await expect(slip(page)).toContainText("Your thoughts are kept here.");
  expect(await page.evaluate(() => (window as unknown as { early: number }).early)).toBe(0);
  await expect(page.locator(".no-signal")).toBeVisible();
  await expect(slip(page).locator(".slip")).toHaveCount(0);
  await still(page);
});

test("what is at the foot rides on the keyboard, and stands over it as it does without one", async ({
  page: watched,
  context,
}) => {
  test.skip((watched.viewportSize()?.width ?? 0) >= 900, "a computer's keyboard covers nothing");
  // (A page of its own: making room for a keyboard is a shift, and is meant.)
  const page = await context.newPage();
  await page.goto("/demo");
  await still(page);
  await context.setOffline(true);
  await expect(page.locator(".no-signal")).toBeVisible({ timeout: 20_000 });
  await still(page);
  await field(page).focus();
  /** How far the key is from the foot, and from what is said over it, once it is there; and its way. */
  const comes = (covered: number) =>
    page.evaluate(async (left) => {
      const at = (what: string) => document.querySelector(what)!.getBoundingClientRect();
      const way = [at("[data-print]").top];
      Object.defineProperty(visualViewport!, "height", {
        value: innerHeight - left,
        configurable: true,
      });
      visualViewport!.dispatchEvent(new Event("resize"));
      const start = performance.now();
      while (performance.now() - start < 900) {
        await new Promise(requestAnimationFrame);
        way.push(at("[data-print]").top);
      }
      return {
        way,
        foot: at(".stage").bottom - at("[data-print]").bottom,
        over: at("[data-print]").top - at(".no-signal").bottom,
        line: at(".no-signal").top - at(".blank textarea").bottom,
      };
    }, covered);
  const up = await comes(330);
  const down = await comes(0);
  expect(up.foot).toBe(12);
  expect(up.over).toBe(down.over);
  expect(up.line).toBeGreaterThanOrEqual(0);
  // From where it was to where it is, and never the other way or there before its time.
  const [first, last] = [up.way[0] as number, up.way.at(-1) as number];
  expect(first - last).toBeGreaterThan(250);
  for (const { way, sign } of [
    { way: up.way, sign: 1 },
    { way: down.way, sign: -1 },
  ])
    way.slice(1).forEach((top, i) => {
      expect(sign * ((way[i] as number) - top)).toBeGreaterThanOrEqual(-1);
    });
  expect(Math.abs((up.way[1] as number) - first)).toBeLessThan(150);
  await context.setOffline(false);
});

test("an app without a lock is not covered as it is left", async ({ page }) => {
  await page.goto("/demo");
  await still(page);
  const covered = await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    return "cover" in document.documentElement.dataset;
  });
  expect(covered).toBe(false);
});

test("a keyboard that is up before the page has its script is reckoned with as well", async ({
  page: watched,
}) => {
  test.skip((watched.viewportSize()?.width ?? 0) >= 900, "a computer's keyboard covers nothing");
  // (A page of its own: making room for a keyboard that is there is a shift, and is meant.)
  const page = await watched.context().newPage();
  // (Seen in Safari on an iPhone: it was up at once, and nothing told of it a second time.)
  await page.addInitScript(() =>
    Object.defineProperty(visualViewport!, "height", {
      get: () => innerHeight - 330,
      configurable: true,
    }),
  );
  await page.goto("/demo");
  await still(page);
  await expect(field(page)).toBeFocused();
  const seen = await page.evaluate(() => innerHeight - 330);
  await expect(page.locator(".stage")).toHaveCSS("height", `${seen}px`);
  await expect(page.getByRole("button", { name: "Print it" })).toBeInViewport();
});

test("a page that Safari moves to its field is put back where it was", async ({ page }) => {
  await page.goto("/demo");
  await still(page);
  const moved = await page.evaluate(async () => {
    // Something for it to be moved over: Safari needs nothing.
    const more = document.createElement("div");
    more.style.cssText = "position:absolute;top:0;width:1px;height:calc(100vh + 80px)";
    document.body.append(more);
    scrollTo(0, 18);
    return scrollY;
  });
  expect(moved).toBe(18);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test("a page that opens while the keyboard is still going has its whole height from the first", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, "a computer's keyboard covers nothing");
  // (The paper has been read once: it opens at once, and not in blind type first.)
  await page.goto("/demo/paper");
  await expect(sheet(page, "paper").locator(".lead")).toBeVisible({ timeout: 30_000 });
  await still(page);
  await sheet(page, "paper").getByRole("button", { name: "Write" }).click();
  await still(page);
  // (Played as above; and it stays, as it does for a moment on a phone after its field is left.)
  const covered = (left: number) =>
    page.evaluate((by) => {
      Object.defineProperty(visualViewport!, "height", {
        value: innerHeight - by,
        configurable: true,
      });
      visualViewport!.dispatchEvent(new Event("resize"));
    }, left);
  const stage = page.locator(".stage");
  const whole = await page.evaluate(() => innerHeight);
  // What moves is a copy, made as the movement begins: how high is the lowest and the highest?
  await page.evaluate(() => {
    const heights: number[] = [];
    Object.assign(window, { heights });
    // (Told of each as it is made: a browser that is busy may paint few of its frames.)
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const each of addedNodes)
          if (each instanceof HTMLElement && each.matches(".folding"))
            heights.push(each.offsetHeight);
    }).observe(document.querySelector(".stage")!, { childList: true, subtree: true });
  });
  await field(page).click();
  await covered(330);
  await expect(stage).toHaveCSS("height", `${whole - 330}px`);
  // The key that prints stays where it is under the finger, and prints.
  await field(page).fill("Ntfjm".repeat(14));
  await page.getByRole("button", { name: "Print it" }).click();
  await expect(field(page)).toHaveValue("");
  await expect(stage).toHaveCSS("height", `${whole - 330}px`);
  await still(page);
  const made = () => page.evaluate(() => (window as unknown as { heights: number[] }).heights);
  // A paper that takes longer to be read than nobody would notice is there in blind type, and does
  // not unfold (spec 23): on a busy machine it is opened again, until it does.
  await expect(async () => {
    if (!(await page.locator("[data-paper-icon]").isVisible())) {
      await sheet(page, "paper").getByRole("button", { name: "Write" }).click();
      await still(page);
      await field(page).click();
      await expect(stage).toHaveCSS("height", `${whole - 330}px`);
    }
    await page.locator("[data-paper-icon]").click();
    await expect(sheet(page, "paper")).toBeVisible();
    await expect(sheet(page, "paper")).not.toHaveAttribute("aria-busy", "true");
    await still(page);
    expect((await made()).length).toBeGreaterThan(0);
  }).toPass({ timeout: 45_000 });
  expect(new Set(await made())).toEqual(new Set([whole]));
  // A word with no end to it goes on in the next line.
  const words = sheet(page, "paper").getByText("NtfjmNtfjm").first();
  await expect(words).toBeVisible();
  const right = await words.evaluate((each) => {
    const range = document.createRange();
    range.selectNodeContents(each);
    return range.getBoundingClientRect().right;
  });
  expect(right).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("after one visit the app opens with no network at all", async ({ page, context, request }) => {
  await ensureSetup(request);
  await signIn(page);
  await page.goto("/");
  await inStep(page);
  // The worker registers once the page is at rest, then fetches what it keeps.
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      {
        timeout: 20_000,
      },
    )
    .toBe("activated");

  await context.setOffline(true);
  // Every address of it is one page, and all of them are here.
  for (const [path, words] of [
    ["/", "Print it"],
    ["/paper", "edition"],
    ["/papers", "Papers"],
    ["/back", "The back page"],
    ["/settings/places", "Closer names"],
    ["/demo/papers", "Papers"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByText(words).filter({ visible: true }).first(), path).toBeVisible();
  }
  // It is set in its own faces, from the device.
  expect(await page.evaluate(() => document.fonts.check('42px "Gloock"'))).toBe(true);
  await context.setOffline(false);
});

test("the worker keeps the app's own files and nothing of the API", async ({ page, request }) => {
  // Signed in, so that the home page is a page and not the way to the passcode.
  await ensureSetup(request);
  await signIn(page);
  await page.goto("/");
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      {
        timeout: 20_000,
      },
    )
    .toBe("activated");
  const kept = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith("feed-"));
    const cache = await caches.open(names[0]!);
    return {
      caches: names.length,
      paths: (await cache.keys()).map((request) => new URL(request.url).pathname),
    };
  });
  expect(kept.caches).toBe(1);
  expect(kept.paths).toContain("/");
  expect(kept.paths).toContain("/demo/workers/back.js");
  expect(kept.paths.some((path) => path.endsWith(".woff2"))).toBe(true);
  expect(kept.paths.some((path) => path.startsWith("/api/"))).toBe(false);
});

test("a new edition waits, says so, and comes in when it is asked for or at the next launch", async ({
  browser,
  request,
}) => {
  await ensureSetup(request);
  // The second build: the same worker, under a new edition's name, put where the server
  // serves it from, as a deployment would.
  const served = fromRoot("apps/web/.next/standalone/apps/web/public/sw.js");
  const build = readFileSync(fromRoot("apps/web/.next/BUILD_ID"), "utf8").trim();
  const original = readFileSync(served, "utf8");
  expect(original).toContain(`"${build}"`);
  const context = await browser.newContext();
  const state = (page: Page) =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return {
        active: registration?.active?.state,
        waiting: registration?.waiting?.state ?? null,
        caches: (await caches.keys()).filter((name) => name.startsWith("feed-")).sort(),
      };
    });
  const deploy = async (page: Page, name: string) => {
    writeFileSync(served, original.replaceAll(`"${build}"`, `"${build}-${name}"`));
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    await expect(slip(page)).toContainText("A new edition is ready.", { timeout: 30_000 });
  };
  try {
    const first = await context.newPage();
    await open(first);
    const beside = await context.newPage();
    await workerReady(first);
    // It is the page that put the first edition on the device, and it stays open.
    await expect
      .poll(() => first.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);
    // Another window of the same edition.
    // (A window that is behind another moves nothing.)
    await beside.bringToFront();
    await open(beside);
    await beside.evaluate(() => void Object.assign(window, { old: true }));

    await first.bringToFront();
    await deploy(first, "second");
    // While it is written on nothing changes hands, and what is being written is not lost.
    await field(first).fill("Still the same page.");
    await first.waitForTimeout(500);
    expect(await state(first)).toEqual({
      active: "activated",
      waiting: "installed",
      caches: [`feed-${build}`, `feed-${build}-second`],
    });
    await first.evaluate(() => void Object.assign(window, { old: true }));
    await slip(first).getByRole("button", { name: "Open it" }).click();
    // The page is loaded again, and stays.
    await expect
      .poll(() => first.evaluate(() => "old" in window).catch(() => true), { timeout: 20_000 })
      .toBe(false);
    await inStep(first);
    // (A page of WebKit's that was loaded as the worker took over can go on reading its state as
    // "activating". What counts is that it is in charge, and answers.)
    await expect
      .poll(() => state(first).catch(() => null), { timeout: 20_000 })
      .toEqual({
        active: expect.stringMatching(/^activat(ed|ing)$/),
        waiting: null,
        caches: [`feed-${build}`, `feed-${build}-second`],
      });
    await beside.bringToFront();
    // The other window is not loaded again by itself, whether it is looked at or not. It goes on
    // working, with what was not fetched yet as well, and says the same.
    await expect(slip(beside)).toContainText("A new edition is ready.");
    await beside.waitForTimeout(500);
    expect(await beside.evaluate(() => "old" in window)).toBe(true);
    await toSettings(beside, "About");
    expect(await beside.evaluate(() => "old" in window)).toBe(true);
    await beside.close();
    expect(
      await first.evaluate(() =>
        Promise.race([
          fetch("/demo/workers/back.js").then((answer) => answer.ok),
          new Promise((done) => setTimeout(() => done("no answer"), 10_000)),
        ]),
      ),
    ).toBe(true);
    await expect(field(first)).toHaveValue("Still the same page.");
    await field(first).fill("");
    await first.waitForTimeout(500);

    // Left alone, it is in charge the next time Feed is opened.
    await inStep(first);
    await deploy(first, "third");
    await first.close();
    const next = await context.newPage();
    await next.goto("/");
    await inStep(next);
    await expect
      .poll(() => state(next), { timeout: 20_000 })
      .toEqual({
        active: "activated",
        waiting: null,
        caches: [`feed-${build}-second`, `feed-${build}-third`],
      });
    // This one was opened under an edition that was there already: it is taken there as well.
    await deploy(next, "fourth");
    await next.evaluate(() => void Object.assign(window, { old: true }));
    await slip(next).getByRole("button", { name: "Open it" }).click();
    await expect
      .poll(() => next.evaluate(() => "old" in window).catch(() => true), { timeout: 20_000 })
      .toBe(false);
  } finally {
    writeFileSync(served, original);
    await context.close();
  }
});
