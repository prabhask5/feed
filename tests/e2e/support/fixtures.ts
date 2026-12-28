// The `test` every e2e spec imports: Playwright's, with the screen-wide invariants checked
// on whatever is on screen when the test ends.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import { openedAlready } from "../../support/app.ts";
import { watch, type Watch } from "./invariants.ts";

const watches = new WeakMap<Page, Watch>();

export const test = base.extend<{
  invariants: Watch;
  checkInvariants: boolean;
  /** Whether Feed opens as it does when it is started, for two and a half seconds. */
  opens: boolean;
}>({
  /** Set to false with `test.use` only by the test that proves the invariants catch things. */
  checkInvariants: [true, { option: true }],
  opens: [false, { option: true }],
  context: async ({ context, opens }, use) => {
    if (!opens) await context.addInitScript(openedAlready);
    await use(context);
  },
  // Each test calls from an address of its own, as the server sees it behind a proxy: the
  // API's limits are per address and per minute, and a suite is many callers in one minute.
  extraHTTPHeaders: async ({ baseURL }, use, testInfo) => {
    // A server that is gone is said as that, and not as a refused connection in every test after it.
    const ended = path.join(
      import.meta.dirname,
      `../../.tmp/server-${new URL(baseURL ?? "http://x").port}-ended.txt`,
    );
    if (existsSync(ended))
      throw new Error(`The server stopped by itself: ${readFileSync(ended, "utf8")}`);
    let n = 0;
    for (const char of testInfo.testId) n = (n * 31 + char.charCodeAt(0)) >>> 0;
    await use({ "X-Forwarded-For": `198.51.100.${1 + (n % 250)}` });
  },
  page: async ({ page, checkInvariants }, use) => {
    const watching = await watch(page);
    watches.set(page, watching);
    await use(page);
    // A test that was skipped before it opened anything has no screen to check.
    if (checkInvariants && page.url() !== "about:blank") {
      // Said in the message itself: the first line of a failure is what a report has room for.
      const problems = await watching.problems();
      expect(problems, `screen-wide invariants: ${problems.join("; ")}`).toEqual([]);
    }
  },
  /** The watch on this test's page, for asking what it has seen so far. */
  invariants: async ({ page }, use) => {
    await use(watches.get(page) as Watch);
  },
});

export { expect };
