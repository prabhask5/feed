// Every page is a static shell (spec 02): the HTML the server sends never holds a thought.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LISTS, SINGLES } from "@feed/shared/seed/corpus";
import { fromRoot } from "../support/paths.ts";

const app = fromRoot("apps/web/.next/server/app");
const pages = existsSync(app)
  ? readdirSync(app, { recursive: true })
      .map(String)
      .filter((file) => file.endsWith(".html"))
  : [];

describe("static shells", () => {
  it("finds the built pages", () => {
    expect(pages, "run `pnpm build` first").toContain("index.html");
    expect(pages).toContain("demo.html");
  });

  it("no page's HTML contains thought text from the seed", () => {
    // Slots are filled in the browser, so the text of a thought is made of these pieces.
    const pieces = [...SINGLES, ...Object.values(LISTS).flat()]
      .flatMap((line) => line.split(/\{\w+\}/))
      .filter((piece) => piece.trim().length >= 12);
    expect(pieces.length).toBeGreaterThan(500);
    for (const page of pages) {
      const html = readFileSync(path.join(app, page), "utf8");
      const found = pieces.filter((piece) => html.includes(piece));
      expect(found, page).toEqual([]);
    }
  });
});
