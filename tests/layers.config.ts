import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const here = import.meta.dirname;

/**
 * The Playwright layers beside the e2e suite: visual baselines, performance traces and the
 * offline run. Each is one project over its own directory.
 */
export default defineConfig({
  outputDir: path.join(here, "test-results"),
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  // TODO(M2) the visual and perf projects get the standalone server, the demo seed and a frozen clock.
  // TODO(M4) the offline project re-runs the offline-capable e2e specs with the network off.
  projects: ["visual", "perf", "offline"].map((name) => ({
    name,
    testDir: path.join(here, name),
    use: { ...devices["iPhone 15 Pro"] },
  })),
});
