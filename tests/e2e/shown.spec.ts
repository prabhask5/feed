// Everything the app can show is in a journey of the demo (spec 18): every text, message and error of
// its source, and every movement. The nine are played one after another as a visitor would have them
// play, only quicker, and what comes by is written down.
import type { Page } from "@playwright/test";
import { CURVES, TIMES } from "../../packages/press/src/motion.ts";
import { keyframes, movements, texts } from "../support/shown.ts";
import { isWide, onSign } from "../support/app.ts";
import { ELSEWHERE, PHONE, PHONE_MOVES, UNSEEN } from "../support/unshown.ts";
import { expect, test } from "./support/fixtures.ts";

test.use({ checkInvariants: false });

/** Runs in every page before its own scripts, and says what is new to it. */
function watchAll(): void {
  const said = new Set<string>();
  const say = (kind: string, what: string) => {
    if (!what || said.has(kind + what)) return;
    said.add(kind + what);
    (window as unknown as { __saw: (kind: string, what: string) => void }).__saw(kind, what);
  };
  const READ = ["aria-label", "title", "placeholder", "alt"];
  const read = (node: Node) => {
    if (node instanceof Text) {
      say("text", node.data.trim());
      // Words that are set letter by letter, or with a part of them in another type.
      for (let up = node.parentElement, i = 0; up && i < 3; up = up.parentElement, i++)
        if ((up.textContent ?? "").length < 500) say("text", (up.textContent ?? "").trim());
    }
    if (node instanceof Element) {
      if (node.closest(".demo-bar, .demo-slip, script, style")) return;
      for (const name of READ) say("text", node.getAttribute(name) ?? "");
      for (const child of node.childNodes) read(child);
    }
  };
  new MutationObserver((all) => {
    for (const each of all) {
      if (each.type === "childList") each.addedNodes.forEach(read);
      else read(each.target);
    }
  }).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: READ,
  });
  addEventListener("animationstart", ({ animationName }) => say("style", animationName), true);
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (frames, options) {
    const { duration = 0, easing = "" } = options as KeyframeAnimationOptions;
    const pace = Number(document.documentElement.style.getPropertyValue("--pace") || 1);
    say("movement", `${Math.round(Number(duration) / pace)} ${easing.replace(/\s/g, "")}`);
    return animate.call(this, frames, options);
  };
}

const play = async (page: Page) => {
  const seen = { text: new Set<string>(), movement: new Set<string>(), style: new Set<string>() };
  await page.exposeFunction("__saw", (kind: keyof typeof seen, what: string) => {
    seen[kind].add(what.replace(/\s+/g, " "));
  });
  await page.addInitScript(watchAll);
  await page.goto("/demo");
  await page.evaluate(() => sessionStorage.setItem("fd-demo-quick", "0.15"));
  await onSign(page, "Journeys");
  await page.getByRole("button", { name: "Play all" }).click();
  const over = (nth: number) =>
    page
      .evaluate((key) => sessionStorage.getItem(key), `fd-demo-over-${nth}`)
      .catch(() => undefined);
  for (let i = 0; i < 9; i++) {
    let end: string | null | undefined;
    await expect.poll(async () => (end = await over(i)), { timeout: 240_000 }).toBeTruthy();
    expect(JSON.parse(end as string)).toMatchObject({ missed: [] });
  }
  return seen;
};

test("everything the app can show is in a journey", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium", "In the others they are played one by one: demo.spec.ts");
  test.setTimeout(1_500_000);
  const wrong: string[] = [];
  page.on("pageerror", (error) => wrong.push(error.message));
  const seen = await play(page);
  // After the last there is the list again, on a page to look around on.
  await expect(page.getByRole("region", { name: "Journeys" })).toBeVisible();
  expect(wrong).toEqual([]);
  const read = [...seen.text];
  await info.attach("seen", { body: JSON.stringify({ read, moved: [...seen.movement] }) });

  // (In January a year has too few thoughts for its crossword, in the demo too: last year's is shown, by its number.)
  const january = new Date().getMonth() === 0 ? { "Your year": "" } : {};
  const elsewhere = { ...UNSEEN, ...january, ...(isWide(page) ? PHONE : {}) };
  const all = texts();
  const words = all.filter(({ words, isIn }) => !(words in elsewhere) && !read.some(isIn));
  expect(words.map(({ words, file }) => `${file}: ${words}`)).toEqual([]);

  // Nothing is excused that is not there any longer.
  const known = new Set(all.map(({ words }) => words));
  expect(Object.keys({ ...UNSEEN, ...PHONE }).filter((each) => !known.has(each))).toEqual([]);

  const curve = (of = "") => of.replace(/\s/g, "");
  const moved = [...seen.movement].map((each) => each.split(" "));
  const still = movements(TIMES, CURVES).filter(
    ({ of, ms, curve: by }) =>
      !(of in ELSEWHERE) &&
      !moved.some(
        ([took, how]) =>
          (ms === undefined || Number(took) === ms) &&
          (by === undefined || curve(how) === curve(by)),
      ),
  );
  expect(still.map(({ of, ms, file }) => `${file}: ${of}, ${ms} ms`)).toEqual([]);
  const excused = isWide(page) ? { ...ELSEWHERE, ...PHONE_MOVES } : ELSEWHERE;
  expect(keyframes().filter((each) => !(each in excused) && !seen.style.has(each))).toEqual([]);
  expect(Object.keys(PHONE_MOVES).filter((each) => !keyframes().includes(each))).toEqual([]);
});
