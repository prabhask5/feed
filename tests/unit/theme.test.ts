// The theme before the first paint (spec 05): the script in the page's head does what
// `applyTheme` left for it, and nothing when the theme is the system's.
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyTheme, THEME_KEY, THEME_SCRIPT } from "@web/lib/client/theme.ts";

function page() {
  const kept = new Map<string, string>();
  const dataset: Record<string, string> = {};
  vi.stubGlobal("document", { documentElement: { dataset } });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
  return { kept, dataset };
}
afterEach(() => vi.unstubAllGlobals());

describe("the theme", () => {
  it("comes with the word that this is an app on a Home Screen, where Safari says so", () => {
    for (const standalone of [true, false, undefined]) {
      const { dataset } = page();
      vi.stubGlobal("navigator", { standalone });
      new Function(THEME_SCRIPT)();
      expect("home" in dataset).toBe(standalone === true);
    }
  });

  it("is set on the page and kept, and the script sets the same on the next page", () => {
    for (const theme of ["night", "day"] as const) {
      const first = page();
      applyTheme(theme);
      expect(first.dataset.theme).toBe(theme);
      const next = page();
      next.kept.set(THEME_KEY, first.kept.get(THEME_KEY) as string);
      new Function(THEME_SCRIPT)();
      expect(next.dataset.theme).toBe(theme);
    }
  });

  it("is the system's when nothing is kept, or what is kept is not a theme", () => {
    const first = page();
    applyTheme("night");
    applyTheme("system");
    expect(first.dataset.theme).toBeUndefined();
    expect(first.kept.has(THEME_KEY)).toBe(false);
    for (const kept of [undefined, "system", "blue"]) {
      const next = page();
      if (kept) next.kept.set(THEME_KEY, kept);
      new Function(THEME_SCRIPT)();
      expect(next.dataset.theme).toBeUndefined();
    }
  });

  it("does not stop the page when storage is not allowed", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
    });
    expect(() => new Function(THEME_SCRIPT)()).not.toThrow();
  });
});
