// Every movement of the board, in the app and in the design, frame by frame: both are set going from
// the same page, their clocks are held, and they are stopped at the same moments (spec 23).
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type pg from "pg";
import { inStep, insert, slip, still } from "../support/app.ts";
import { clearLockout, PASSCODE } from "../support/journal.ts";
import { fromRoot } from "../support/paths.ts";
import { begins, hold, pass } from "./support/clock.ts";
import {
  apart,
  DEVICES,
  expect,
  type Pair,
  type Sample,
  SAMPLES,
  strip,
  test,
  TODAY,
  TOKENS,
} from "./support/pair.ts";

interface Movement {
  /** Where both begin: the app's address, and the prototype's still. */
  at?: string;
  hash?: string;
  /** What is done before the clocks are held. */
  before?: (pair: Pair, db: pg.Client) => Promise<unknown>;
  samples?: Sample[];
  app: (page: Page) => Promise<unknown>;
  /** The same in the prototype, whose functions are the page's own. */
  board: string;
  /** How long it is looked at. */
  ms: number;
  /** Hundredths of a frame that may be other than the design's, where it is known why. */
  within?: number;
  /** Only so much of the screen, from its top: below it the two do not say the same. */
  above?: number;
  /** Only on a phone: with the blank page always beside the paper it is no movement, or not the same. */
  narrow?: boolean;
}

const of = (page: Page, view: string) => page.locator(`.stage > [data-view="${view}"]`);
/** The story after the lead: wherever on the page there was room for it. */
const overheard = (page: Page) => of(page, "paper").locator(".item", { hasText: "Overheard" });
const key = (page: Page, view: string, name: string) =>
  of(page, view)
    .locator(".bar")
    .getByRole("button", { name, exact: true })
    // The page's own clock is held: nothing is waited for.
    .dispatchEvent("click");
const words = (page: Page) => page.getByRole("textbox", { name: "Your thought" });
const SONG = "Every song sounds better when you’re the one who found it.";
const openStory: Movement["before"] = async ({ app }) => {
  await overheard(app).click();
  await expect(of(app, "story")).toBeVisible();
};

/** Locks the app behind the owner's passcode, and types all of one but its last figure. */
const locked =
  (typed: string): Movement["before"] =>
  async ({ app, board }) => {
    // The same squares are full in the prototype, and its shutter is as far up. Only the last figure
    // tells it whether it is the right one.
    const filled = typed === "00000" ? typed : "29014";
    await board.evaluate(`S.locked = "${filled}"; lift();
      $$(".slots i").forEach((e, i) => i < ${typed.length} && e.classList.add("on"))`);
    await app.context().clearCookies();
    clearLockout();
    await app.goto("/signin");
    await expect(app.locator(".keys")).not.toHaveAttribute("data-resting");
    await app.keyboard.type(PASSCODE);
    await inStep(app);
    await app.addInitScript(() => {
      localStorage.removeItem("fd-lock-seen");
      localStorage.setItem(
        "fd-lock",
        JSON.stringify({
          ...JSON.parse(localStorage.getItem("fd-lock") as string),
        }),
      );
    });
    await app.reload();
    await expect(of(app, "lock")).toBeVisible();
    await expect(app.locator(".keys")).not.toHaveAttribute("data-resting");
    await app.keyboard.type(typed);
    await expect(of(app, "lock").locator(".slots [data-filled]")).toHaveCount(typed.length);
    // The shutter comes to rest, in both.
    for (const page of [app, board])
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document
                .getAnimations()
                .filter((each) => Number.isFinite(each.effect?.getComputedTiming().endTime)).length,
          ),
        )
        .toBe(0);
  };

/** What is counted in a worker is late by so much, by the page's clock, from now on. */
const late: Movement["before"] = ({ app }) =>
  app.evaluate((ms) => ((window as unknown as { __late: number }).__late = ms), WAITING + UNSEEN);
/** The app shows nothing for this long, and then that it waits; the prototype waits from the start. */
const UNSEEN = 120;
const WAITING = 1000;
const goes = async (app: Page, name: string) => {
  await key(app, "paper", name);
  // The answer is there, and waits for the clock.
  await app.waitForTimeout(400);
  await pass(app, UNSEEN);
};

/** The token the prototype invents. */
const MINTED = (readFileSync(fromRoot("tests/board/approved/app.js"), "utf8").match(
  /<code>(fd_\w+)</,
) ?? [])[1] as string;
/**
 * What the server knows comes when the page's own clock says so: `after` so many milliseconds, or
 * not before it is asked for again.
 */
const served = (app: Page, after: number | null) =>
  app.evaluate(
    ([wait, devices, tokens, minted]) => {
      const w = window as unknown as { __fetch?: typeof fetch };
      const real = (w.__fetch ??= window.fetch.bind(window));
      const say = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      window.fetch = async (ask, init) => {
        const path = String(ask instanceof Request ? ask.url : ask);
        if (path.endsWith("/auth/session")) return say({ access_token: "invented" });
        const list = path.endsWith("/devices")
          ? { devices }
          : path.endsWith("/tokens")
            ? init?.method === "POST"
              ? { token: minted }
              : { tokens }
            : undefined;
        if (!list) return real(ask, init);
        if (wait === null) return say({}, 503);
        if (wait) await new Promise((done) => setTimeout(done, wait));
        return say(list);
      };
    },
    [after, DEVICES, TOKENS, MINTED] as const,
  );
/** To a page behind the settings, from the papers, as the owner goes. */
const inSettings =
  (row: string, after: number | null = 0): Movement["before"] =>
  async ({ app }) => {
    await served(app, after);
    await of(app, "papers").getByRole("button", { name: "Settings" }).click();
    await expect(of(app, "settings")).toBeVisible();
    if (row) {
      await of(app, "settings").getByRole("button", { name: row }).click();
      await expect(of(app, "page")).toBeVisible();
      await still(app);
    }
  };

const MOVEMENTS: Record<string, Movement> = {
  "a thought is printed": {
    hash: "s-typed",
    before: ({ app }) => words(app).fill(SONG),
    app: (app) => of(app, "write").getByRole("button", { name: "Print it" }).dispatchEvent("click"),
    board: "void print()",
    ms: 1300,
  },
  "the headline fits itself": {
    before: async ({ app, board }) => {
      await words(app).fill("Snow.");
      await board.evaluate(`ta.value = "Snow."; fit(true)`);
    },
    app: (app) => words(app).fill("Snow. It makes the whole street hold its breath."),
    board: `ta.value = "Snow. It makes the whole street hold its breath."; fit()`,
    ms: 220,
  },
  "today’s paper unfolds": {
    app: (app) =>
      of(app, "write")
        .getByRole("button", { name: /^Paper/ })
        .dispatchEvent("click"),
    board: `void go("paper")`,
    ms: 600,
    narrow: true,
  },
  "a blank sheet comes up": {
    at: "/paper",
    hash: "s-paper",
    app: (app) => key(app, "paper", "Write"),
    board: `void go("write")`,
    ms: 500,
    narrow: true,
  },
  "a story opens": {
    at: "/paper",
    hash: "s-paper",
    app: (app) => overheard(app).dispatchEvent("click"),
    board: `void openStory(on(TODAY)[1].id, $('#paper [data-story="' + on(TODAY)[1].id + '"]'))`,
    ms: 480,
  },
  "a story closes": {
    at: "/paper",
    hash: "s-story",
    before: openStory,
    app: (app) => of(app, "story").getByRole("button", { name: "Today" }).dispatchEvent("click"),
    board: "void closeStory()",
    ms: 480,
    // In the prototype what was around the words comes back for the last moment, over them.
    within: 4.5,
  },
  "the paper turns to its back page": {
    at: "/paper",
    hash: "s-paper",
    app: (app) => key(app, "paper", "Back page"),
    board: `void go("back")`,
    // To the last letter of the last clue.
    ms: 1900,
  },
  "and back to its front": {
    at: "/back",
    hash: "s-back",
    app: (app) => key(app, "back", "Front page"),
    board: `void go("paper")`,
    ms: 700,
  },
  "the paper goes on the pile": {
    at: "/paper",
    hash: "s-paper",
    before: ({ board }) => board.evaluate("drawStand()"),
    app: (app) => key(app, "paper", "Papers"),
    board: `void go("stand")`,
    ms: 560,
  },
  "the papers cover the back page": {
    at: "/back",
    hash: "s-back",
    before: ({ board }) => board.evaluate("drawStand()"),
    app: (app) => key(app, "back", "Papers"),
    board: `void go("stand")`,
    ms: 560,
  },
  "the settings cover the papers": {
    at: "/papers",
    hash: "s-stand",
    app: (app) =>
      of(app, "papers").getByRole("button", { name: "Settings" }).dispatchEvent("click"),
    board: `void go("settings")`,
    ms: 560,
    // Lower down the app has two rows more.
    above: 470,
  },
  "the papers cover the settings": {
    at: "/papers",
    hash: "s-settings",
    above: 470,
    before: inSettings(""),
    app: (app) =>
      of(app, "settings")
        .getByRole("button", { name: "Papers", exact: true })
        .dispatchEvent("click"),
    board: `void go("stand")`,
    ms: 560,
  },
  "the devices arrive": {
    at: "/papers",
    hash: "s-settings",
    before: async (pair, db) => {
      await pair.app.evaluate(() =>
        localStorage.setItem("fd-lines", JSON.stringify({ devices: 3, tokens: 2 })),
      );
      await inSettings("", null)?.(pair, db);
      await pair.app.waitForTimeout(300);
      await served(pair.app, 700);
    },
    app: (app) =>
      of(app, "settings").getByRole("button", { name: "Devices" }).dispatchEvent("click"),
    board: `drawPage("devices"); void cover("page"); void comes("devices", wait(700))`,
    ms: 1260,
    // The rows of the settings, under the page that covers them, are not all the same.
    within: 4,
  },
  "a token is made": {
    at: "/papers",
    hash: "s-tokens",
    above: 540,
    before: async (pair, db) => {
      await inSettings("Write from anywhere")?.(pair, db);
      await pair.app.getByLabel("What is the new one for?").fill("Bus stop");
      await pair.board.evaluate(`$("#tn").value = "Bus stop"; document.activeElement?.blur()`);
      await pair.app.getByLabel("What is the new one for?").blur();
    },
    app: (app) => app.getByRole("button", { name: "Make a token" }).dispatchEvent("click"),
    board: "void mint()",
    ms: 480,
  },
  "the squares turn over": {
    at: "/papers",
    hash: "s-pad",
    before: async (pair, db) => {
      await inSettings("Passcode")?.(pair, db);
      const { app, board } = pair;
      await of(app, "page")
        .getByRole("button", { name: /^Change it/ })
        .click();
      await still(app);
      await app.keyboard.type(PASSCODE);
      await expect(app.getByRole("heading", { name: "A new one" })).toBeVisible();
      await app.waitForTimeout(600);
      await app.keyboard.type("55721");
      await board.evaluate(`void ask(1).then(() => { for (const k of "55721") void pad(k); })`);
      await board.waitForTimeout(1200);
    },
    app: (app) => app.keyboard.type("0"),
    board: `void pad("0")`,
    ms: 760,
  },
  "a paper is taken from the pile": {
    at: "/papers",
    hash: "s-stand",
    app: (app) => of(app, "papers").locator('[data-day="2026-12-21"]').dispatchEvent("click"),
    board: `void openDay("2026-12-21", tileRect("2026-12-21"))`,
    ms: 600,
  },
  "yesterday’s paper comes from under today’s": {
    at: "/paper",
    hash: "s-paper",
    before: async ({ app, board }) => {
      for (const [page, scroll] of [
        [app, '[data-view="paper"] [data-scroll]'],
        [board, "#paper .scroll"],
      ] as const)
        await page.locator(scroll).evaluate((at) => at.scrollTo(0, at.scrollHeight));
    },
    app: (app) => of(app, "paper").locator(".beneath").dispatchEvent("click"),
    board: `void under("2026-12-22", $("#paper .under"))`,
    ms: 680,
  },
  "a thought is thrown away": {
    at: "/paper",
    hash: "s-story",
    before: openStory,
    app: (app) =>
      of(app, "story").getByRole("button", { name: "Throw away" }).dispatchEvent("click"),
    board: "void tear()",
    // Until the slip that offers to undo it is there.
    ms: 1100,
  },
  "a thought is corrected": {
    at: "/paper",
    hash: "s-story",
    before: async (pair, db) => {
      await openStory(pair, db);
      const { app, board } = pair;
      const corrected =
        "Overheard on the platform: “I’m not late, I’m very early for the next one.”";
      await of(app, "story").getByRole("button", { name: "Edit" }).click();
      await of(app, "story").getByRole("textbox").fill(corrected);
      await board.locator("[data-edit]").click();
      await board.locator("#ed").fill(corrected);
    },
    app: (app) =>
      of(app, "story").getByRole("button", { name: "Print the correction" }).dispatchEvent("click"),
    board: "void correct()",
    ms: 560,
  },
  "night spreads from the moon": {
    at: "/paper",
    hash: "s-paper",
    app: (app) => app.emulateMedia({ colorScheme: "dark" }),
    board: "void night(true)",
    ms: 700,
  },
  "more arrives while the paper is read": {
    at: "/paper",
    hash: "s-paper",
    before: async ({ app, board }, db) => {
      const more: [string, string][] = [
        ["22:58", "The tea went cold while I looked for the mug."],
        ["23:01", "A good chair is mostly about the lamp next to it."],
      ];
      for (const [at, text] of more)
        await insert(db, text, new Date(`${TODAY}T${at}:00Z`), {
          place_id: (await db.query("select md5('Home')::uuid as id")).rows[0].id,
          weather: JSON.stringify({ kind: "clear", temp_c: null }),
        });
      await expect(slip(app)).toContainText("Two more", { timeout: 30_000 });
      await board.evaluate(
        (thoughts) => {
          const w = window as unknown as { more: () => void };
          w.more = () =>
            (0, eval)(
              `slip("Two more from another device", "Show", () => shuffle(() => { ALL.push(...${JSON.stringify(thoughts)}); drawPaper(); }), 1e6)`,
            );
          w.more();
        },
        more.map(([at, text], i) => ({
          id: `a${i}`,
          day: TODAY,
          h: Number(at.slice(0, 2)),
          m: Number(at.slice(3)),
          place: "Home",
          wx: "clear",
          text,
        })),
      );
      await app.waitForTimeout(500);
      await app.locator(".slip .away").evaluate((at) => at.remove());
    },
    app: (app) => slip(app).getByRole("button", { name: "Show" }).dispatchEvent("click"),
    board: `$(".slip button").click()`,
    ms: 760,
  },
  "stories are found": {
    at: "/papers",
    hash: "s-stand",
    samples: SAMPLES.filter(
      (each, i) => SAMPLES.findLastIndex((other) => other[5] === each[5]) === i,
    ),
    before: async ({ app, board }) => {
      await app.getByRole("searchbox").click();
      await board.locator("#q").click();
      // The index is made and read before anything is asked of it.
      await app.waitForTimeout(800);
    },
    app: (app) => app.getByRole("searchbox").fill("moon"),
    board: `$("#q").value = "moon"; find("moon")`,
    ms: 460,
  },
  "a wrong passcode": {
    at: "/",
    hash: "s-lock",
    before: locked("00000"),
    app: (app) => app.keyboard.type("0"),
    board: `void key("0")`,
    ms: 700,
  },
  // (On a computer the design leaves the place beside the blank page empty; the app opens the
  // day's paper there with it.)
  "the right passcode": {
    narrow: true,
    at: "/",
    hash: "s-lock",
    before: locked(PASSCODE.slice(0, -1)),
    app: (app) => app.keyboard.type(PASSCODE.slice(-1)),
    board: `void key("3")`,
    ms: 1500,
    // The app reads the journal before the page opens out of the squares, and is some milliseconds
    // behind in the fastest part of that. Before it and after it nothing differs.
    within: 14,
  },
  "the back page is counted": {
    at: "/paper",
    hash: "s-paper",
    before: late,
    app: (app) => goes(app, "Back page"),
    board: `drawBack(); unsolved(); show("back"); void press("back", wait(${WAITING})).then(solve)`,
    ms: 1700,
  },
  "the papers are counted": {
    at: "/paper",
    hash: "s-paper",
    before: late,
    app: (app) => goes(app, "Papers"),
    board: `drawStand(); show("stand"); void press("stand", wait(${WAITING}))`,
    ms: 1700,
  },
  "the signal goes": {
    app: (app) => app.evaluate(() => void dispatchEvent(new Event("offline"))),
    board: "void signal(false)",
    ms: 560,
  },
};

const SHOTS = 9;

for (const [name, movement] of Object.entries(MOVEMENTS))
  test(name, async ({ pairs, journal, viewport }, info) => {
    test.skip(
      movement.narrow === true && (viewport?.width ?? 0) >= 900,
      "on a computer the two are not the same thing",
    );
    test.slow();
    const pair = await pairs.open({
      at: movement.at,
      hash: movement.hash,
      samples: movement.samples,
    });
    await movement.before?.(pair, journal);
    await pair.app.waitForTimeout(400);
    const { app, board } = pair;
    for (const page of [app, board]) await hold(page);
    await movement.app(app);
    await board.evaluate(movement.board);
    await begins(app);
    await begins(board);
    const { width, height } = app.viewportSize() as { width: number; height: number };
    const clip = { x: 0, y: 0, width, height: movement.above ?? height };
    const frames: [Buffer, Buffer][] = [];
    const other: number[] = [];
    for (let i = 0; i <= SHOTS; i++) {
      if (i > 0) for (const page of [app, board]) await pass(page, movement.ms / SHOTS);
      const frame: [Buffer, Buffer] = [
        await app.screenshot({ animations: "allow", clip }),
        await board.screenshot({ animations: "allow", clip }),
      ];
      frames.push(frame);
      other.push(Number((await apart(...frame)).toFixed(2)));
    }
    await strip(frames, info.outputPath("frames.png"));
    expect(Math.max(...other), `hundredths of each picture: ${other.join(", ")}`).toBeLessThan(
      movement.within ?? 1,
    );
  });
