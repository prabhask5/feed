import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { JOURNAL_URL } from "./playwright.config.ts";

const here = import.meta.dirname;
/** These layers have a server of their own, which nobody sets up. */
const serve = `node ${path.join(here, "e2e/support/serve-standalone.mjs")}`;
const LAYERS_URL = `http://127.0.0.1:${Number(new URL(JOURNAL_URL).port) + 5}`;

/**
 * The Playwright layers beside the e2e suite: visual baselines, performance traces and the
 * offline run. Each is one project over its own directory, against the production build.
 */
export default defineConfig({
  outputDir: path.join(here, "test-results"),
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: { baseURL: LAYERS_URL },
  snapshotPathTemplate: path.join(here, "visual/baselines/{arg}-{projectName}{ext}"),
  projects: [
    // The baselines are made on Linux, where CI compares them; WebKit there paints at 1×.
    {
      name: "visual-phone",
      testDir: path.join(here, "visual"),
      use: { ...devices["iPhone 15 Pro"], deviceScaleFactor: 1 },
    },
    {
      name: "visual-desktop",
      testDir: path.join(here, "visual"),
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      // Chromium, because only it can slow the processor, report long tasks and weigh the heap.
      name: "perf",
      testDir: path.join(here, "perf"),
      testIgnore: ["sync.spec.ts", "journal.spec.ts"],
      use: {
        ...devices["iPhone 15 Pro"],
        browserName: "chromium",
        defaultBrowserType: "chromium",
        // With the frame rate uncapped, the time between two frames is what a frame costs.
        launchOptions: { args: ["--disable-frame-rate-limit", "--disable-gpu-vsync"] },
      },
    },
    // The journal's own measures (time to cursor, the first sync of a large archive),
    // against a journal on the local stack. Its own
    // project: the stack's containers on the same machine would slow the frames `perf` measures.
    {
      name: "sync",
      testDir: path.join(here, "perf"),
      testMatch: ["journal.spec.ts", "sync.spec.ts"],
      use: {
        ...devices["iPhone 15 Pro"],
        browserName: "chromium",
        defaultBrowserType: "chromium",
        // As `perf`: with the frame rate uncapped, the time between two frames is what a frame costs.
        launchOptions: { args: ["--disable-frame-rate-limit", "--disable-gpu-vsync"] },
      },
    },
    // Twenty minutes of use in one page, and the heap weighed each minute (spec 17).
    {
      name: "soak",
      testDir: path.join(here, "soak"),
      use: { ...devices["iPhone 15 Pro"], browserName: "chromium", defaultBrowserType: "chromium" },
    },
    // The journal with the network off, on the phone it is made for.
    { name: "offline", testDir: path.join(here, "offline"), use: { ...devices["iPhone 15 Pro"] } },
  ],
  webServer: [
    {
      command: `${serve} ${new URL(LAYERS_URL).port}`,
      cwd: path.resolve(here, ".."),
      url: `${LAYERS_URL}/api/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      // An instance nobody has set up: the baselines and the feed's measures look at the demo
      // and at the first step of setup.
      env: { FEED_DATA_DIR: path.join(here, ".tmp/layers") },
    },
    {
      // The journal the e2e suite uses, for the layers that need thoughts on a server: the
      // first sync of a large archive, and the app with the network off.
      command: `${serve} ${new URL(JOURNAL_URL).port}`,
      cwd: path.resolve(here, ".."),
      url: `${JOURNAL_URL}/api/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { FEED_DATA_DIR: path.join(here, ".tmp/journal") },
    },
  ],
});
