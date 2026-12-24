// Keeping what moves fast (spec 17): nothing in the app's styles or markup runs a live filter.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromRoot, ROOT } from "../support/paths.ts";

const files = execFileSync(
  "git",
  ["ls-files", "-co", "--exclude-standard", "apps/web", "packages"],
  {
    cwd: ROOT,
    encoding: "utf8",
  },
)
  .split("\n")
  .filter((file) => /\.(css|tsx|ts)$/.test(file));

const BANNED: [what: string, pattern: RegExp][] = [
  ["an SVG filter", /<fe[A-Z]\w+|feTurbulence|feDisplacementMap|feGaussianBlur|<filter\b/],
  ["backdrop-filter", /backdrop-?filter/i],
  ["a blur filter", /filter\s*:\s*[^;]*blur\(/],
  ["a drop-shadow filter", /filter\s*:\s*[^;]*drop-shadow\(/],
  [
    "an animation of layout",
    /transition(-property)?\s*:[^;]*\b(width|height|top|left|margin|padding|box-shadow)\b/,
  ],
];

describe("the art is cooked, not simmered", () => {
  it("finds the styles and components to check", () => {
    expect(files.filter((file) => file.endsWith(".css")).length).toBeGreaterThan(2);
    expect(files.length).toBeGreaterThan(20);
  });

  it.each(BANNED)("no file uses %s", (_what, pattern) => {
    // One is allowed: along the tear of a page that is thrown away, whose halves are drawn once and
    // then only moved.
    const read = (file: string) =>
      readFileSync(fromRoot(file), "utf8").replace(/^\.torn \{[^}]*\}/m, "");
    const found = files.filter((file) => pattern.test(read(file)));
    expect(found).toEqual([]);
  });

  it("animates only transform and opacity", () => {
    const css = files
      .filter((file) => file.endsWith(".css"))
      .map((file) => readFileSync(fromRoot(file), "utf8"))
      .join("\n");
    const frames = [
      ...css.matchAll(/@keyframes\s+[\w-]+\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g),
    ].map((m) => m[1] ?? "");
    expect(frames.length).toBeGreaterThan(0);
    for (const body of frames) {
      const properties = [...body.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]);
      for (const property of properties) {
        expect(["opacity", "transform", "scale", "translate", "rotate"]).toContain(property);
      }
    }
  });
});
