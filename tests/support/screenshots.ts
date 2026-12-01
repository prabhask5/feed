// Takes the screenshots a design pull request shows: every screen of every direction, on a
// phone and on a desktop, with the demo archive and a frozen clock.
//
//   pnpm build && pnpm screenshots [--out dir] [--only a/feed]
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, devices, webkit } from "@playwright/test";
import { fromRoot } from "./paths.ts";

const { values } = parseArgs({
  options: {
    out: { type: "string", default: fromRoot("tests/test-results/screenshots") },
    only: { type: "string" },
  },
});
const out = path.resolve(values.out);
mkdirSync(out, { recursive: true });

const PORT = 3190;
const NOW = new Date("2026-11-30T21:30:00");
const DIRECTIONS = ["a", "b", "c"];
const SCREENS = [
  "feed",
  "year",
  "compose",
  "sketch",
  "search",
  "places",
  "almanac",
  "lock",
  "night",
  "type",
];

const server = spawn(
  process.execPath,
  [fromRoot("tests/e2e/support/serve-standalone.mjs"), String(PORT)],
  {
    stdio: "ignore",
  },
);
try {
  for (let i = 0; ; i++) {
    const up = await fetch(`http://127.0.0.1:${PORT}/api/v1/health`).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    if (i > 100) throw new Error("The server did not start.");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  const phone = await (await webkit.launch()).newContext({ ...devices["iPhone 15 Pro"] });
  const desktop = await (
    await chromium.launch()
  ).newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const shots: [string, typeof phone][] = [
    ["phone", phone],
    ["desktop", desktop],
  ];
  const pages = ["specimen", ...DIRECTIONS.flatMap((d) => SCREENS.map((s) => `${d}/${s}`))].filter(
    (name) => !values.only || name.startsWith(values.only),
  );
  for (const name of pages) {
    for (const [device, context] of shots) {
      const page = await context.newPage();
      await page.clock.setFixedTime(NOW);
      await page.goto(`http://127.0.0.1:${PORT}/design${name === "specimen" ? "" : `/${name}`}`);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(700);
      if (name.endsWith("/year")) {
        await page.locator(".year-title").scrollIntoViewIfNeeded();
        await page.mouse.wheel(0, 260);
        await page.waitForTimeout(900);
      }
      if (name.endsWith("/compose")) {
        await page.getByRole("button", { name: "Stamp" }).click();
        await page.locator("#thought").fill("Lanterns coming on along the canal one by one.");
        await page.waitForTimeout(400);
      }
      await page.screenshot({
        path: path.join(out, `${name.replace("/", "-")}-${device}.png`),
        fullPage: name === "specimen",
      });
      await page.close();
    }
    console.info(name);
  }
  await phone.browser()?.close();
  await desktop.browser()?.close();
} finally {
  server.kill("SIGTERM");
}
