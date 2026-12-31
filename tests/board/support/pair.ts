// The app and the design it was approved from, side by side: the same thoughts, the same minute of
// the same evening, the same size of screen (spec 23). `approved/` is the prototype on the board, as
// it was approved, and changes only when the maintainer approves
// another design.
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import sharp from "sharp";
import { type Browser, expect, type Page, test as base } from "@playwright/test";
import { empty, emptyJournal, inStep, openedAlready, OWNER, still } from "../../support/app.ts";
import { signIn } from "../../support/journal.ts";
import { fromRoot } from "../../support/paths.ts";
import { hold, withClock } from "./clock.ts";

/** A thought of the board's: day, hour, minute, place, weather, words. */
export type Sample = [string, number, number, string, string, string];
export const TODAY = "2026-12-23";
/** Two minutes past eleven that evening, which is what the board says. */
export const NOW = new Date(`${TODAY}T23:02:00Z`);
/** What the server knows of devices and tokens, as the board has it. */
const [seen, yesterday] = ["2026-12-23T12:00:00Z", "2026-12-22T12:00:00Z"];
const device = (id: string, name: string, last_seen_at: string) => ({
  id,
  name,
  kind: "web",
  last_seen_at,
  current: id === "a",
});
export const DEVICES = [
  device("a", "Safari on iPhone", seen),
  device("b", "Feed on iPhone", "2026-12-23T22:57:40Z"),
  device("c", "Chrome on MacBook", yesterday),
];
export const TOKENS = [
  { id: "a", name: "iPhone app", hint: "fd_8Kq2", last_used_at: null },
  { id: "b", name: "Morning script", hint: "fd_x2Af", last_used_at: seen },
];
/** (Of the address the app is tested at: one of another says so.) */
export const passkeys = (host: string) => [
  { id: "a", name: "This iPhone", created_at: seen, last_used_at: seen, host },
  { id: "b", name: "MacBook", created_at: "2026-12-03T12:00:00Z", last_used_at: yesterday, host },
];
const HOME = { latitude: 40.6782, longitude: -73.9442 };
const BOARD = "http://board.example/";
const APPROVED = fromRoot("tests/board/approved");
const FONTS: Record<string, string> = {
  "franklin.woff2": "libre-franklin-wght-normal.woff2",
  "gloock.woff2": "gloock-400-normal.woff2",
  "grenze.woff2": "grenze-gotisch-700-normal.woff2",
  "stix.woff2": "stix-two-text-400-normal.woff2",
};

const written = readFileSync(path.join(APPROVED, "data.js"), "utf8");
export const SAMPLES = JSON.parse(
  written.slice(written.indexOf("["), written.lastIndexOf("]") + 1),
) as Sample[];

/** Puts thoughts on the server, as the owner's other devices would have. */
async function fill(db: pg.Client, samples: Sample[]): Promise<void> {
  await empty(db);
  await db.query(
    `insert into fd_places (id, user_id, name, lat, lng, source)
     select md5(name)::uuid, ${OWNER}, name, case when name = 'Home' then $2::float end, case when name = 'Home' then $3::float end, 'owner'
     from unnest($1::text[]) name`,
    [[...new Set(SAMPLES.map((each) => each[3]))], HOME.latitude, HOME.longitude],
  );
  await db.query(
    `insert into fd_settings (user_id, place, weather, lock_after_s) values (${OWNER}, true, true, 300)`,
  );
  await db.query(
    `insert into fd_thoughts (id, user_id, body, written_at, tz, place_id, weather)
     select gen_random_uuid(), ${OWNER}, t->>5, ((t->>0)::date + make_interval(hours => (t->>1)::int, mins => (t->>2)::int)) at time zone 'UTC', 'UTC',
       md5(t->>3)::uuid, jsonb_build_object('kind', t->>4, 'temp_c', null)
     from jsonb_array_elements($1::jsonb) t`,
    [JSON.stringify(samples)],
  );
}

export interface Pair {
  app: Page;
  board: Page;
}

interface Options {
  samples?: Sample[];
  night?: boolean;
  /** The address the app is opened at. */
  at?: string;
  /** What of the prototype is shown: a still or a motion by its name, or the blank page. */
  hash?: string;
  /** Both clocks are held once the pages are there. */
  held?: boolean;
  /** Nobody has signed in, or set Feed up. */
  unset?: boolean;
}

export class Pairs {
  readonly #browser: Browser;
  readonly #db: pg.Client;
  readonly #screen: { width: number; height: number };
  readonly #url: string;
  /** Each test comes from an address of its own, or together they ask more than one may in a minute. */
  readonly #address = `198.51.100.${1 + Math.floor(Math.random() * 250)}`;
  #open: Page[] = [];

  constructor(
    browser: Browser,
    db: pg.Client,
    screen: { width: number; height: number },
    url: string,
  ) {
    this.#browser = browser;
    this.#db = db;
    this.#screen = screen;
    this.#url = url;
  }

  async open({
    samples = SAMPLES,
    night = false,
    at = "/",
    hash = "s-write",
    held = false,
    unset = false,
  }: Options = {}): Promise<Pair> {
    await fill(this.#db, samples);
    // A window each: a page behind another is given no frames, and nothing that moves on it arrives.
    const how = {
      baseURL: this.#url,
      viewport: this.#screen,
      hasTouch: this.#screen.width < 900,
      isMobile: this.#screen.width < 900,
      deviceScaleFactor: 1,
      timezoneId: "UTC",
      locale: "en",
      colorScheme: night ? ("dark" as const) : ("light" as const),
      geolocation: HOME,
      permissions: ["geolocation"],
      serviceWorkers: "block" as const,
      extraHTTPHeaders: { "X-Forwarded-For": this.#address },
    };
    const [app, board] = [
      await (await this.#browser.newContext(how)).newPage(),
      await (await this.#browser.newContext(how)).newPage(),
    ];
    this.#open = [app, board];
    await app.addInitScript(openedAlready);
    await app.addInitScript(() => {
      // What a worker says can be made to come late, by the page's own clock.
      const listen = Worker.prototype.addEventListener;
      Worker.prototype.addEventListener = function (
        this: Worker,
        kind: string,
        hear: (event: Event) => void,
        ...rest: [AddEventListenerOptions?]
      ) {
        const late = () => (window as unknown as { __late?: number }).__late ?? 0;
        listen.call(
          this,
          kind,
          (event) => void (late() ? setTimeout(() => hear(event), late()) : hear(event)),
          ...rest,
        );
      } as typeof listen;
      localStorage.setItem("fd-install-hint", "1");
      localStorage.setItem("fd-place-here", "1");
    });
    for (const page of [app, board]) await withClock(page, NOW);
    await board.route(`${BOARD}**`, (route) => {
      const name = new URL(route.request().url()).pathname.slice(1) || "index.html";
      const font = FONTS[path.basename(name)];
      return route.fulfill({
        path: font ? fromRoot(`apps/web/public/fonts/${font}`) : path.join(APPROVED, name),
      });
    });
    await board.goto(`${BOARD}#${hash}${night ? "-night" : ""}`);
    await board.evaluate(() => document.fonts.ready);
    if (!unset) await signIn(app);
    await app.goto(at);
    if (!unset) {
      await inStep(app);
      // Opened again, as on every day but the first: the device knows the owner's settings.
      await app.reload();
      await inStep(app);
      await still(app);
    }
    await app.evaluate(() => document.fonts.ready);
    // Everything the app does in its first idle moment is behind it.
    await app.waitForTimeout(300);
    if (held) for (const page of [app, board]) await hold(page);
    return { app, board };
  }

  async close(): Promise<void> {
    for (const page of this.#open) await page.context().close();
  }
}

export const test = base.extend<{ pairs: Pairs }, { journal: pg.Client }>({
  journal: [
    async ({ playwright }, use, info) => {
      const db = await emptyJournal(playwright, info.project.use.baseURL);
      await use(db);
      await empty(db);
      await db.end();
    },
    { scope: "worker" },
  ],
  pairs: async ({ browser, journal, viewport, baseURL }, use) => {
    const pairs = new Pairs(
      browser,
      journal,
      viewport as { width: number; height: number },
      baseURL as string,
    );
    await use(pairs);
    await pairs.close();
  },
});

const GRAIN = 4;
/** How different a color has to be before anyone would say so, of 255. */
const SEEN = 36;

/**
 * How much of two pictures is not the same, in hundredths. They are looked at from a step back: a
 * line that is a pixel over is the same line, and a word that is another word is not.
 */
export async function apart(app: Buffer, board: Buffer): Promise<number> {
  const { width = 0, height = 0 } = await sharp(app).metadata();
  const size = { width: Math.round(width / GRAIN), height: Math.round(height / GRAIN) };
  const [a, b] = await Promise.all(
    [app, board].map((each) =>
      sharp(each)
        .removeAlpha()
        .resize({ ...size, fit: "fill", kernel: "cubic" })
        .raw()
        .toBuffer(),
    ),
  );
  let other = 0;
  for (let i = 0; i < a!.length; i += 3)
    if (
      Math.max(
        Math.abs(a![i]! - b![i]!),
        Math.abs(a![i + 1]! - b![i + 1]!),
        Math.abs(a![i + 2]! - b![i + 2]!),
      ) > SEEN
    )
      other++;
  return (other / (a!.length / 3)) * 100;
}

/** Where two pictures differ, for saying it: the box around it, in points. */
export async function where(app: Buffer, board: Buffer): Promise<string> {
  const { width = 0 } = await sharp(app).metadata();
  const [a, b] = await Promise.all(
    [app, board].map((each) => sharp(each).removeAlpha().raw().toBuffer()),
  );
  const box = [Infinity, Infinity, 0, 0];
  for (let i = 0; i < a!.length; i += 3)
    if (Math.abs(a![i]! - b![i]!) + Math.abs(a![i + 1]! - b![i + 1]!) > 2 * SEEN) {
      const [x, y] = [(i / 3) % width, Math.floor(i / 3 / width)];
      box[0] = Math.min(box[0]!, x);
      box[1] = Math.min(box[1]!, y);
      box[2] = Math.max(box[2]!, x);
      box[3] = Math.max(box[3]!, y);
    }
  return `from ${box[0]},${box[1]} to ${box[2]},${box[3]}`;
}

/** Pairs of pictures as one: the app above, the design under it, from left to right in time. */
export async function strip(pictures: [app: Buffer, board: Buffer][], file: string): Promise<void> {
  const { width = 0, height = 0 } = await sharp(pictures[0]![0]).metadata();
  const scale = Math.min(1, 420 / width);
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
  mkdirSync(path.dirname(file), { recursive: true });
  await sharp({
    create: {
      width: pictures.length * (w + 6),
      height: 2 * h + 10,
      channels: 3,
      background: "#ff00aa",
    },
  })
    .composite(
      await Promise.all(
        pictures.flatMap((pair, x) =>
          pair.map(async (picture, y) => ({
            input: await sharp(picture).resize(w, h).toBuffer(),
            left: x * (w + 6),
            top: y * (h + 10),
          })),
        ),
      ),
    )
    .png()
    .toFile(file);
}

export { expect };
