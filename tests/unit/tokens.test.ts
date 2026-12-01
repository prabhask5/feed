// Design tokens (spec 03): the generated CSS matches its source, and every ink can be read
// on every paper it is used on.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrast, renderTokens, tokens, type Theme } from "@feed/ui-tokens";
import { fromRoot } from "../support/paths.ts";

describe("tokens", () => {
  it("css/tokens.css is generated from tokens.json", () => {
    expect(
      readFileSync(fromRoot("packages/ui-tokens/css/tokens.css"), "utf8"),
      "run `pnpm tokens`",
    ).toBe(renderTokens());
  });

  it("measures contrast as WCAG does", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
  });

  it.each(["day", "night"] as const)(
    "every ink meets AA on the page and on plain paper, by %s",
    (theme: Theme) => {
      const papers = [
        tokens.stocks[tokens.page[theme] as keyof typeof tokens.stocks][theme],
        tokens.stocks.plain[theme],
      ];
      for (const name of tokens.text as (keyof typeof tokens.color)[]) {
        for (const paper of papers) {
          expect(
            contrast(tokens.color[name][theme], paper),
            `${name} on ${paper}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );

  it("gives every colour and every stock a value for both themes", () => {
    for (const value of [...Object.values(tokens.color), ...Object.values(tokens.stocks)]) {
      expect(value.day).toMatch(/^#[0-9a-f]{6}$/);
      expect(value.night).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(renderTokens()).toContain('[data-theme="night"]');
    expect(renderTokens()).toContain("@media (prefers-color-scheme: dark)");
  });
});
