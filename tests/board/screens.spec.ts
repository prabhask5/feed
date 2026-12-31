// Every screen the board shows, in the app and in the design, by day and by night.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type pg from "pg";
import { fromRoot } from "../support/paths.ts";
import { LAYERS_URL } from "../layers.config.ts";
import { insert, papers, slip, still, spoil } from "../support/app.ts";
import {
  apart,
  DEVICES,
  NOW,
  expect,
  type Pair,
  type Sample,
  SAMPLES,
  strip,
  test,
  TODAY,
  passkeys,
  TOKENS,
  where,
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
/** The story after the lead: wherever on the page there was room for it. */
const overheard = (page: Page) => of(page, "paper").locator(".item", { hasText: "Overheard" });
const MORE: Sample[] = [
  "Someone is practising the trumpet and getting better.",
  "Every kitchen has one drawer that gave up.",
  "The bus driver waved at the other bus driver.",
  "Salt is just very small ice that never melts.",
].map((words, i) => [TODAY, 9 + i, 14, "Out", "clear", words]);

/** So many thoughts today, as the prototype invents them. */
const FULL = readFileSync(fromRoot("tests/board/approved/motion.js"), "utf8");
const LINES = [...(FULL.match(/const FILL = \[(.*)\];/)?.[1] ?? "").matchAll(/'([^']+)'/g)].map(
  (found) => found[1] as string,
);
const filled = (count: number): Sample[] => [
  ...SAMPLES.filter((each) => each[0] !== TODAY),
  ...Array.from({ length: count }, (_, i): Sample => [
    TODAY,
    9 + Math.floor(i * 0.45),
    (i * 17) % 60,
    ["Home", "Out", "Train", "Work"][i % 4] as string,
    "clear",
    LINES[i % LINES.length] as string,
  ]),
];
/** The token the prototype invents. */
const MINTED = readFileSync(fromRoot("tests/board/approved/app.js"), "utf8").match(
  /token = '(fd_\w+)'/,
)?.[1] as string;
/** What only the server knows, as the prototype invents it. */
const knows = async ({ app }: Pair) => {
  await app.route("**/api/v1/devices", (route) => route.fulfill({ json: { devices: DEVICES } }));
  await app.route("**/api/v1/tokens", (route) =>
    route.fulfill({
      json: route.request().method() === "POST" ? { token: MINTED } : { tokens: TOKENS },
    }),
  );
  await app.route("**/api/v1/auth/passkeys", (route) =>
    route.fulfill({ json: { passkeys: passkeys(new URL(app.url()).hostname) } }),
  );
};
const behind =
  (page: string): Screen["ready"] =>
  async (pair) => {
    await knows(pair);
    await pair.app.goto(`/settings/${page}`);
    await expect(of(pair.app, "page")).toBeVisible();
    await expect(pair.app.locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(pair.app.getByText("cannot be reached just now")).toHaveCount(0);
  };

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
  "a paper with three thoughts": { hash: "s-p3", at: "/paper", samples: filled(3) },
  "a paper with seven": { hash: "s-p7", at: "/paper", samples: filled(7) },
  "a paper with fourteen": { hash: "s-p14", at: "/paper", samples: filled(14) },
  "a paper with thirty": { hash: "s-p30", at: "/paper", samples: filled(30) },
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
      await overheard(app).click();
      await expect(of(app, "story")).toBeVisible();
    },
  },
  "the settings": {
    hash: "s-settings",
    at: "/settings",
    ready: async (pair) => {
      await knows(pair);
      await pair.app.reload();
      await expect(of(pair.app, "settings")).toContainText("This one and 2 others");
      await expect(of(pair.app, "settings")).toContainText("2 in use");
      // (Each has its own version.)
      const version = await of(pair.app, "settings")
        .getByText(/^Version/)
        .textContent();
      await pair.board.evaluate(
        `for (const at of document.querySelectorAll("#settings small"))
           if (at.textContent.startsWith("Version")) at.textContent = ${JSON.stringify(version)}`,
      );
    },
  },
  "the devices": { hash: "s-devices", ready: behind("devices") },
  "signing a device out is asked first": {
    hash: "s-ask",
    ready: async (pair, db) => {
      await behind("devices")?.(pair, db);
      await pair.app.getByRole("button", { name: "Sign out: Chrome on MacBook" }).click();
      await expect(pair.app.getByRole("alertdialog")).toBeVisible();
    },
  },
  "the tokens": { hash: "s-tokens", ready: behind("api-tokens") },
  "a new token": {
    hash: "s-minted",
    ready: async (pair, db) => {
      const { app, board } = pair;
      await behind("api-tokens")?.(pair, db);
      await app.getByRole("button", { name: "Make a token" }).click();
      await expect(app.getByRole("group", { name: "The new token" })).toBeVisible();
      await board.evaluate(
        `document.querySelector(".copies code").textContent = ${JSON.stringify(new URL(app.url()).origin)}`,
      );
    },
  },
  "the passcode's page": {
    hash: "s-passcode",
    ready: async (pair, db) => {
      await behind("passcode")?.(pair, db);
      // (An address that is a number has no passkeys, and the app is tested at one.)
      await pair.board.getByRole("button", { name: "Add a passkey" }).evaluate((at) => at.remove());
    },
  },
  "a new passcode": { hash: "s-pad", ready: behind("new-passcode") },
  "the lock": {
    hash: "s-lock",
    ready: async ({ app }) => {
      // Locked at once.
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
        },
      );
      await app.reload();
      await expect(app.locator('.stage > [data-view="lock"]')).toBeVisible();
      await expect(app.locator(".keys")).not.toHaveAttribute("data-resting");
    },
  },
  "setting up": {
    hash: "s-setup",
    unset: true,
    at: `${LAYERS_URL}/setup`,
    ready: async ({ app, board }) => {
      await app.route("**/api/v1/setup/check", (route) => {
        const isWrong = route.request().postDataJSON().field === "service_role_key";
        const message = "That is the publishable key again. The secret key is the other one.";
        return route.fulfill({ json: { ok: !isWrong, message: isWrong ? message : "" } });
      });
      const secret = "123456789012";
      await app.getByLabel("Supabase address").fill("https://database.example.com");
      await app.getByLabel("Publishable key").fill("eyJhbGciOi…");
      await app.getByLabel("Secret key").fill(secret);
      await app.getByLabel("Secret key").blur();
      await expect(app.locator('[data-found="right"]')).toHaveCount(2);
      await expect(app.locator('[data-found="wrong"]')).toHaveCount(1);
      await board.locator("#f2").evaluate((at: HTMLInputElement, typed) => {
        at.type = "password";
        at.value = typed;
      }, secret);
      // The two keys have the names that Supabase gives them now, which the design does not know.
      await board.evaluate(() => {
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const text = walk.currentNode as Text;
          text.data = text.data
            .replace(/^Anon key$/, "Publishable key (anon)")
            .replace(/^Service role key$/, "Secret key (service role)")
            .replace("the anon key", "the publishable key")
            .replace("The service role key", "The secret key");
        }
      });
    },
  },
  "an address of nothing": {
    hash: "s-wrong",
    ready: async ({ app }) => {
      await app.goto("/nowhere");
      await expect(of(app, "lost")).toBeVisible();
    },
  },
  "a page that broke": {
    hash: "s-broke",
    ready: async ({ app }) => {
      await spoil(app, "2026-12-20", "words");
      await app.goto("/paper/2026-12-20");
      await expect(app.getByRole("heading", { name: "Somebody spilled the ink." })).toBeVisible();
    },
  },
  "a slip": {
    hash: "s-slip",
    at: "/paper",
    ready: async ({ app }, db) => {
      for (const words of ["One more.", "And another."]) await insert(db, words, NOW);
      await expect(slip(app)).toContainText("Two more from another device.", { timeout: 40_000 });
    },
  },
  "no signal, as it is said": {
    hash: "s-lost",
    ready: async ({ app }) => {
      await app.context().setOffline(true);
      await expect(slip(app)).toContainText("Your thoughts are kept here.");
    },
  },
  "no signal, from then on": {
    hash: "s-offline",
    ready: async ({ app, board }) => {
      await app.context().setOffline(true);
      await expect(app.locator(".no-signal")).toBeVisible({ timeout: 10_000 });
      await board.evaluate("noSignal(0)");
    },
  },
};

/** Takes both as they are now, keeps them side by side, and says how far apart they are. */
async function compare(
  pair: Pair,
  file: string,
  above?: number,
): Promise<{ other: number; at: string }> {
  await still(pair.app);
  await pair.app.waitForTimeout(250);
  // The cat's tail is where it begins, in both.
  for (const page of [pair.app, pair.board])
    await page.evaluate(() => {
      for (const each of document.getAnimations())
        if (each.effect?.getComputedTiming().iterations === Infinity) {
          // (As a style of its own: Chromium does not always draw a paused one where it is put.)
          each.pause();
          each.currentTime = 0;
          each.commitStyles();
          each.cancel();
        }
    });
  const { width, height } = pair.app.viewportSize() as { width: number; height: number };
  const clip = { x: 0, y: 0, width, height: above ?? height };
  const shot = (page: Page) => page.screenshot({ animations: "allow", clip });
  const pictures: [Buffer, Buffer] = [await shot(pair.app), await shot(pair.board)];
  await strip([pictures], file);
  return { other: await apart(...pictures), at: await where(...pictures) };
}

for (const [name, screen] of Object.entries(SCREENS))
  for (const night of [false, true])
    test(`${name}${night ? ", at night" : ""}`, async ({ pairs, journal }, info) => {
      // (What comes from another device may take half a minute, when nobody says that it is there.)
      test.setTimeout(90_000);
      const pair = await pairs.open({ ...screen, night });
      await screen.ready?.(pair, journal);
      const { other, at } = await compare(pair, info.outputPath("pair.png"), screen.above);
      expect(other, `hundredths of the picture, ${at}`).toBeLessThan(0.5);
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
      const { other, at } = await compare(pair, info.outputPath(`${day}.png`));
      expect.soft(other, `hundredths of the picture, ${day}, ${at}`).toBeLessThan(0.5);
    }
  });
