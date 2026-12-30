// Takes the README's pictures of the app, on the demo's invented thoughts and at a fixed moment.
//
//   pnpm build && pnpm screenshots [--out dir] [--channel chrome]
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { type Browser, chromium, type Page } from "@playwright/test";
import sharp, { type OverlayOptions } from "sharp";
import { field, paper, papers, still, story, write } from "./app.ts";
import { fromRoot } from "./paths.ts";

const { values } = parseArgs({
  options: {
    out: { type: "string", default: fromRoot(".github/assets") },
    /** A browser that is installed, when Playwright's own is not. */
    channel: { type: "string" },
    at: { type: "string", default: "2026-10-21T21:47:00" },
  },
});
const out = path.resolve(values.out);
mkdirSync(out, { recursive: true });

const PORT = 3190;
const URL = `http://127.0.0.1:${PORT}`;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

const SCREENS: ((page: Page) => Promise<unknown>)[] = [
  async (page) => {
    await page.goto(`${URL}/demo`);
    await field(page).fill("Every song sounds better when you’re the one who found it.");
  },
  async (page) => {
    await page.goto(`${URL}/demo/paper`);
    await paper(page).locator(".lead").waitFor();
  },
  async (page) => {
    await page.goto(`${URL}/demo/paper`);
    await paper(page).locator("[data-story]").first().click();
    await story(page).waitFor();
  },
  async (page) => {
    await page.goto(`${URL}/demo/papers`);
    await papers(page).locator(".tile").nth(8).waitFor();
  },
  (page) => page.goto(`${URL}/demo/back`),
];

async function open(
  browser: Browser,
  size: { width: number; height: number },
  night: boolean,
): Promise<Page> {
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 2,
    colorScheme: night ? "dark" : "light",
  });
  const page = await context.newPage();
  // The demo without its slip.
  await page.addInitScript(() => {
    sessionStorage.setItem("fd-demo", "bare");
    sessionStorage.setItem("fd-install-hint", "1");
  });
  await page.clock.setFixedTime(new Date(values.at));
  return page;
}
/** The page as it is once nothing on it moves. */
async function picture(page: Page): Promise<Buffer> {
  await page.evaluate(() => document.fonts.ready);
  // The demo's years come in behind the page, and the papers and the crossword wait for them.
  await page.waitForTimeout(6000);
  await still(page);
  return page.screenshot({ caret: "hide" });
}

/** Five phones side by side, each with a little room about it. */
async function phones(browser: Browser, night: boolean): Promise<void> {
  const page = await open(browser, PHONE, night);
  const [gap, corner] = [32, 52];
  const [width, height] = [PHONE.width * 2, PHONE.height * 2];
  const mask = Buffer.from(
    `<svg width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${corner * 2}"/></svg>`,
  );
  const placed: OverlayOptions[] = [];
  for (const [i, screen] of SCREENS.entries()) {
    await screen(page);
    const input = await sharp(await picture(page))
      .composite([{ input: mask, blend: "dest-in" }])
      .png()
      .toBuffer();
    placed.push({ input, left: gap + i * (width + gap), top: gap });
  }
  const sheet = await sharp({
    create: {
      width: gap + SCREENS.length * (width + gap),
      height: height + gap * 2,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(placed)
    .png()
    .toBuffer();
  await sharp(sheet)
    .resize({ width: 2000 })
    .webp({ quality: 88 })
    .toFile(path.join(out, night ? "phone-night.webp" : "phone.webp"));
}

async function desktop(browser: Browser, night: boolean): Promise<void> {
  const page = await open(browser, DESKTOP, night);
  await page.goto(`${URL}/demo/paper`);
  await paper(page).locator(".lead").waitFor();
  await write(page).waitFor();
  await sharp(await picture(page))
    .resize({ width: 1800 })
    .webp({ quality: 88 })
    .toFile(path.join(out, night ? "desktop-night.webp" : "desktop.webp"));
}

const server = spawn(
  process.execPath,
  [fromRoot("tests/e2e/support/serve-standalone.mjs"), String(PORT)],
  { stdio: "ignore" },
);
try {
  for (let i = 0; ; i++) {
    const up = await fetch(`${URL}/api/v1/health`).then(
      (answer) => answer.ok,
      () => false,
    );
    if (up) break;
    if (i > 100) throw new Error("The server did not start.");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const browser = await chromium.launch(values.channel ? { channel: values.channel } : {});
  for (const night of [false, true]) {
    await phones(browser, night);
    await desktop(browser, night);
  }
  await browser.close();
} finally {
  server.kill("SIGTERM");
}
