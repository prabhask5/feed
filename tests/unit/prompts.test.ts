// The prompt deck (spec 13): two hundred cards, and the same two hundred in the migration
// that puts them in the database as in the text the app is built from.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUILTIN_PROMPTS, DECK } from "@feed/shared/prompts";
import { fromRoot } from "../support/paths.ts";

describe("the built-in deck", () => {
  it("is two hundred different cards, forty of each kind, each short enough for one line", () => {
    expect(Object.keys(DECK)).toEqual([
      "noticing",
      "remembering",
      "wondering",
      "wanting",
      "small joys",
    ]);
    for (const cards of Object.values(DECK)) expect(cards).toHaveLength(40);
    expect(BUILTIN_PROMPTS).toHaveLength(200);
    expect(new Set(BUILTIN_PROMPTS.map((card) => card.text)).size).toBe(200);
    for (const { text } of BUILTIN_PROMPTS) {
      expect(text.length, text).toBeLessThanOrEqual(72);
      expect(text, text).toBe(text.trim());
    }
  });

  it("is what migration 0007 puts in the database, card for card", () => {
    const sql = readFileSync(fromRoot("packages/db/migrations/0007_prompts.sql"), "utf8");
    const from = sql.indexOf("unnest(array[");
    const to = sql.indexOf("]", from);
    expect(from).toBeGreaterThan(0);
    // Each card is a quoted SQL string, a quote within it doubled.
    const inSql = [...sql.slice(from, to).matchAll(/'((?:[^']|'')*)'/g)].map((found) =>
      (found[1] as string).replaceAll("''", "'"),
    );
    expect(inSql).toEqual(BUILTIN_PROMPTS.map((card) => card.text));
  });
});
