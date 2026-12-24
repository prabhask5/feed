// Every screen the board shows, in the app and in the design, by day and by night.
import type { Page } from "@playwright/test";
import type pg from "pg";
import { LAYERS_URL } from "../layers.config.ts";
import { insert, papers, slip, still } from "../support/app.ts";
import {
  apart,
  NOW,
  expect,
  type Pair,
  type Sample,
  SAMPLES,
  strip,
  test,
  TODAY,
} from "./support/pair.ts";

interface Screen {
  samples?: Sample[];
  at?: string;
  /** The prototype's still of it. */
  hash: string;
  /** Nobody has signed in, or set Feed up. */
  unset?: boolean;
  ready?: (pair: Pair, db: pg.Client) => Promise<unknown>;
  /** Only so much of the screen, from its top: below it the two do not say the same. */
  above?: number;
}
const of = (page: Page, view: string) => page.locator(`.stage > [data-view="${view}"]`);
const MORE: Sample[] = [
  "Someone is practising the trumpet and getting better.",
  "Every kitchen has one drawer that gave up.",
  "The bus driver waved at the other bus driver.",
  "Salt is just very small ice that never melts.",
].map((words, i) => [TODAY, 9 + i, 14, "Out", "clear", words]);

const SCREENS: Record<string, Screen> = {
  "the blank page": { hash: "s-write" },
  "a page being written": {
    hash: "s-typed",
    ready: async ({ app }) =>
      app
        .getByRole("textbox", { name: "Your thought" })
        .fill("Every song sounds better when you’re the one who found it."),
  },
  "today’s paper": { hash: "s-paper", at: "/paper" },
  "a paper with a lot in it": { hash: "s-many", at: "/paper", samples: [...SAMPLES, ...MORE] },
  "a paper with one thought": {
    hash: "s-one",
    at: "/paper",
    samples: SAMPLES.filter((each) => each[0] !== TODAY || each[1] === 22),
  },
  "a paper with nothing in it": {
    hash: "s-none",
    at: "/paper",
    samples: SAMPLES.filter((each) => each[0] !== TODAY),
    // The weather of a day nobody wrote on is not known, and the app does not make one up.
    ready: ({ board }) =>
      board
        .locator("#paper .ears p")
        .first()
        .evaluate((at) => (at.textContent = "Full moon")),
  },
  "the papers": { hash: "s-stand", at: "/papers" },
  "no papers": { hash: "s-nopapers", at: "/papers", samples: [] },
  "a search": {
    hash: "s-search",
    at: "/papers",
    // (The prototype shows a thought that was invented twice once.)
    samples: SAMPLES.filter(
      (each, i) => SAMPLES.findLastIndex((other) => other[5] === each[5]) === i,
    ),
    ready: async ({ app, board }) => {
      await app.getByRole("searchbox").fill("moon");
      await board.locator("#q").focus();
      await expect(papers(app).locator(".hit").first()).toBeVisible();
    },
  },
  "a search that finds nothing": {
    hash: "s-nomatch",
    at: "/papers",
    ready: async ({ app, board }) => {
      await app.getByRole("searchbox").fill("giraffe");
      await board.locator("#q").focus();
      await expect(papers(app).getByText("giraffe")).toBeVisible();
    },
  },
  "the back page": { hash: "s-back", at: "/back" },
  "too early for the back page": { hash: "s-noclues", at: "/back", samples: SAMPLES.slice(-4) },
  "a story": {
    hash: "s-story",
    at: "/paper",
    ready: async ({ app }) => {
      await of(app, "paper").locator(".item").first().click();
      await expect(of(app, "story")).toBeVisible();
    },
  },
  // (The rows after the switches say how this journal is: how many devices, and two pages more.)
  "the settings": { hash: "s-settings", at: "/settings", above: 470 },
  "the lock": {
    hash: "s-lock",
    ready: async ({ app }) => {
      // Locked at once, on a device that has a passkey.
      await app.addInitScript(
        (lock) => {
          localStorage.setItem("fd-lock", JSON.stringify(lock));
          localStorage.removeItem("fd-lock-seen");
        },
        {
          verifier: "invented",
          shape: { kind: "digits", length: 6 },
          after: 0,
          version: 1,
          stale: false,
          fails: 0,
          until: 0,
          passkey: "invented",
          asked: true,
        },
      );
      await app.reload();
      await expect(app.locator('.stage > [data-view="lock"]')).toBeVisible();
      await expect(app.locator(".keys")).not.toHaveAttribute("data-resting");
    },
  },
  // (The fields hold nothing yet, where the prototype's hold an example; and there is one thing more
  // to say under them.)
  "setting up": { hash: "s-setup", unset: true, at: `${LAYERS_URL}/setup`, above: 250 },
  "a slip": {
    hash: "s-slip",
    at: "/paper",
    ready: async ({ app, board }, db) => {
      for (const words of ["One more.", "And another."]) await insert(db, words, NOW);
      await expect(slip(app)).toContainText("Two more from another device", {
        timeout: 30_000,
      });
      // The app does not know what kind of device it was. And the slip can be put away.
      await board.locator(".slip span").evaluate((at) => {
        at.textContent = "Two more from another device";
      });
      await app.locator(".slip .away").evaluate((at) => at.remove());
    },
  },
  "no signal": { hash: "s-offline", ready: async ({ app }) => app.context().setOffline(true) },
};

/** Takes both as they are now, keeps them side by side, and says how far apart they are. */
async function compare(pair: Pair, file: string, above?: number): Promise<number> {
  await still(pair.app);
  await pair.app.waitForTimeout(250);
  // The cat's tail is where it begins, in both.
  for (const page of [pair.app, pair.board])
    await page.evaluate(() => {
      for (const each of document.getAnimations())
        if (each.effect?.getComputedTiming().iterations === Infinity) {
          each.pause();
          each.currentTime = 0;
        }
    });
  const { width, height } = pair.app.viewportSize() as { width: number; height: number };
  const clip = { x: 0, y: 0, width, height: above ?? height };
  const shot = (page: Page) => page.screenshot({ animations: "allow", clip });
  const pictures: [Buffer, Buffer] = [await shot(pair.app), await shot(pair.board)];
  await strip([pictures], file);
  return apart(...pictures);
}

for (const [name, screen] of Object.entries(SCREENS))
  for (const night of [false, true])
    test(`${name}${night ? ", at night" : ""}`, async ({ pairs, journal }, info) => {
      const pair = await pairs.open({ ...screen, night });
      await screen.ready?.(pair, journal);
      expect(
        await compare(pair, info.outputPath("pair.png"), screen.above),
        "hundredths of the picture",
      ).toBeLessThan(0.5);
    });

for (const night of [false, true])
  test(`a paper of each day of the week${night ? ", at night" : ""}`, async ({ pairs }, info) => {
    const pair = await pairs.open({ at: "/paper", hash: "s-paper", night });
    for (const day of [
      "2026-12-21",
      "2026-12-20",
      "2026-12-19",
      "2026-12-18",
      "2026-12-17",
      "2026-12-16",
      "2026-12-22",
    ]) {
      await pair.app.goto(`/paper/${day}`);
      await expect(of(pair.app, "paper")).toContainText(String(Number(day.slice(8))));
      await pair.board.evaluate(`drawPaper("${day}"); ink("paper")`);
      expect
        .soft(
          await compare(pair, info.outputPath(`${day}.png`)),
          `hundredths of the picture, ${day}`,
        )
        .toBeLessThan(0.5);
    }
  });
