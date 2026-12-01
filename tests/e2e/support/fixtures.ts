// The `test` every e2e spec imports: Playwright's, with the screen-wide invariants checked
// on whatever is on screen when the test ends.
import { test as base, expect, type Page } from "@playwright/test";
import { watch, type Watch } from "./invariants.ts";

const watches = new WeakMap<Page, Watch>();

export const test = base.extend<{ invariants: Watch; checkInvariants: boolean }>({
  /** Set to false with `test.use` only by the test that proves the invariants catch things. */
  checkInvariants: [true, { option: true }],
  page: async ({ page, checkInvariants }, use) => {
    const watching = await watch(page);
    watches.set(page, watching);
    await use(page);
    // A test that was skipped before it opened anything has no screen to check.
    if (checkInvariants && page.url() !== "about:blank") {
      expect(await watching.problems(), "screen-wide invariants").toEqual([]);
    }
  },
  /** The watch on this test's page, for asking what it has seen so far. */
  invariants: async ({ page }, use) => {
    await use(watches.get(page) as Watch);
  },
});

export { expect };
