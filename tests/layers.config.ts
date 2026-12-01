import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { JOURNAL_URL } from "./playwright.config.ts";

const here = import.meta.dirname;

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
  use: { baseURL: JOURNAL_URL },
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
      use: {
        ...devices["iPhone 15 Pro"],
        browserName: "chromium",
        defaultBrowserType: "chromium",
        // With the frame rate uncapped, the time between two frames is what a frame costs.
        launchOptions: { args: ["--disable-frame-rate-limit", "--disable-gpu-vsync"] },
      },
    },
    // TODO(M4) the offline-capable e2e specs again, with the network off.
    { name: "offline", testDir: path.join(here, "offline"), use: { ...devices["iPhone 15 Pro"] } },
  ],
  webServer: {
    command: `node ${path.join(here, "e2e/support/serve-standalone.mjs")} ${new URL(JOURNAL_URL).port}`,
    cwd: path.resolve(here, ".."),
    url: `${JOURNAL_URL}/api/v1/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
