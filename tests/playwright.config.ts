import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const here = import.meta.dirname;
const PORT = Number(process.env.E2E_PORT ?? 3100);
/** A journal instance, and beside it one in demo-only mode. */
export const JOURNAL_URL = `http://127.0.0.1:${PORT}`;
export const DEMO_ONLY_URL = `http://127.0.0.1:${PORT + 1}`;

const serve = `node ${path.join(here, "e2e/support/serve-standalone.mjs")}`;
const server = (url: string, env: Record<string, string>) => ({
  command: `${serve} ${new URL(url).port}`,
  cwd: path.resolve(here, ".."),
  url: `${url}/api/v1/health`,
  reuseExistingServer: !process.env.CI,
  timeout: 120_000,
  env,
});

/**
 * WebKit on Linux paints in software, slowly at the iPhone's 3× pixel density. What the specs
 * check is laid out in CSS pixels, so on Linux the WebKit projects render at 1×.
 */
const webkitOnLinux = process.platform === "linux" ? { deviceScaleFactor: 1 } : {};

/**
 * Every spec in tests/e2e runs in every project below, against the production standalone
 * build. WebKit with the iPhone descriptor is the closest automated stand-in for iOS Safari
 * and the primary target; the Chromium phone adds real touch input.
 *
 * CI reads the project names from this file, so adding or removing one changes its matrix.
 */
export default defineConfig({
  testDir: path.join(here, "e2e"),
  outputDir: path.join(here, "test-results"),
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [
        ["list"],
        ["github"],
        ["html", { open: "never", outputFolder: path.join(here, "playwright-report") }],
      ]
    : [["list"]],
  use: {
    baseURL: JOURNAL_URL,
    // Recording a trace runs Playwright's snapshotter inside the page, long enough to break
    // the long-task invariant by itself, so a trace is only taken when a test is retried.
    trace: "on-first-retry",
    // Animations on, as on real devices.
    reducedMotion: "no-preference",
  },
  projects: [
    {
      name: "webkit-iphone",
      use: { ...devices["iPhone 15 Pro"], ...webkitOnLinux },
    },
    {
      name: "chromium-iphone",
      use: { ...devices["iPhone 15 Pro"], browserName: "chromium", defaultBrowserType: "chromium" },
    },
    {
      name: "chromium-desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "firefox-desktop",
      use: { ...devices["Desktop Firefox"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "webkit-ipad",
      use: { ...devices["iPad Pro 11"], ...webkitOnLinux },
    },
  ],
  webServer: [
    // The journal keeps its configuration in a directory the specs can empty (support/journal.ts).
    server(JOURNAL_URL, { FEED_DATA_DIR: path.join(here, ".tmp/journal") }),
    server(DEMO_ONLY_URL, {
      FEED_DEMO_ONLY: "true",
      FEED_DATA_DIR: path.join(here, ".tmp/demo-only"),
    }),
  ],
});
