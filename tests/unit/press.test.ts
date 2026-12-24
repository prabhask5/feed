// The press (spec 23): the seven papers can be read, a headline's size follows from its length,
// a picture follows from its thought, and only what a browser can move cheaply is ever moved.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compose, GROUNDS, type Scene, SKIES } from "@feed/press";
import { headlineSize, splitThought } from "@feed/shared/edition/headline";
import { blend, contrast, paperOf, renderPapers, WEEKDAYS } from "@feed/ui-tokens/papers";
import { fromRoot } from "../support/paths.ts";

describe("the papers", () => {
  it("measures contrast as WCAG does", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
  });

  it("css/papers.css is generated from papers.json", () => {
    expect(
      readFileSync(fromRoot("packages/ui-tokens/css/papers.css"), "utf8"),
      "run `pnpm tokens`",
    ).toBe(renderPapers());
  });

  it.each(["day", "night"] as const)("everything that is read meets AA, by %s", (theme) => {
    const read = [
      ["ink", "paper"],
      ["soft", "paper"],
      ["spot", "paper"],
      ["on", "spot"],
      ["paper", "ink"],
      ["ink", "dent"],
      ["soft", "dent"],
    ] as const;
    WEEKDAYS.forEach((name, weekday) => {
      const sheet = paperOf(weekday, theme);
      for (const [text, under] of read) {
        expect(
          contrast(sheet[text], sheet[under]),
          `${text} on ${under}, ${name}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  });

  it("no two days next to each other have the same paper", () => {
    for (const theme of ["day", "night"] as const) {
      WEEKDAYS.forEach((_, weekday) => {
        expect(paperOf(weekday, theme).paper).not.toBe(paperOf((weekday + 1) % 7, theme).paper);
      });
    }
  });

  it("blends as color-mix does, and knows only seven days", () => {
    expect(blend("#ffffff", 0.5, "#000000")).toBe("#808080");
    expect(blend("#2a1a24", 1, "#f3c9bd")).toBe("#2a1a24");
    expect(() => paperOf(7, "day")).toThrow(RangeError);
  });
});

describe("a headline", () => {
  it("is smaller the longer it is, and changes only where a size ends", () => {
    expect([1, 24, 25, 62, 63, 100, 101, 180, 181, 5000].map(headlineSize)).toEqual([
      52, 52, 42, 42, 34, 34, 28, 28, 23, 23,
    ]);
  });

  it("is the whole thought up to 180 letters", () => {
    const text = `${"a".repeat(178)}. b`.slice(0, 180);
    expect(splitThought(text)).toEqual({ headline: text, story: "" });
  });

  it("is the first sentence of a longer one, and nothing of it is lost", () => {
    const first = "The train slowed down so gently that nobody looked up.";
    const rest = "It was raining. ".repeat(12).trim();
    expect(splitThought(`${first} ${rest}`)).toEqual({ headline: first, story: rest });
  });

  it("a longer thought with no sentence of a headline's length is all story", () => {
    for (const text of ["word ".repeat(50).trim(), `No. ${"word ".repeat(50).trim()}`])
      expect(splitThought(text)).toEqual({ headline: "", story: text });
  });

  it("takes time that grows with the text, and no faster", () => {
    const text = "a ".repeat(200_000);
    const start = performance.now();
    splitThought(text);
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe("a picture", () => {
  const scene: Scene = { hour: 22.9, moon: 0.46, sky: "clear", ground: "roofs", seed: "a" };

  it("is the same every time for the same thought", () => {
    for (const ground of GROUNDS)
      for (const sky of SKIES)
        expect(compose({ ...scene, ground, sky }, 342, 150)).toEqual(
          compose({ ...scene, ground, sky }, 342, 150),
        );
  });

  it("differs with the hour, the moon, the weather, the place and the thought", () => {
    const drawn = [
      scene,
      { ...scene, hour: 12 },
      { ...scene, moon: 0.1 },
      ...SKIES.slice(1).map((sky) => ({ ...scene, sky })),
      ...GROUNDS.slice(1).map((ground) => ({ ...scene, ground })),
      { ...scene, seed: "b" },
    ].map((each) => JSON.stringify(compose(each, 342, 150)));
    expect(new Set(drawn).size).toBe(drawn.length);
  });

  it("has more ink at night than at noon, and dots that never touch their neighbours' middles", () => {
    const ink = (hour: number) =>
      compose({ ...scene, hour }, 342, 150).dots.reduce((sum, [, , r]) => sum + r * r, 0);
    expect(ink(23)).toBeGreaterThan(ink(12) * 2);
    for (const [, , radius] of compose(scene, 342, 150).dots) expect(radius).toBeLessThan(3);
  });
});

describe("what moves", () => {
  const source = readdirSync(fromRoot("packages/press/src"))
    .map((file) => readFileSync(fromRoot(`packages/press/src/${file}`), "utf8"))
    .join("\n");

  it("goes through one place, whose frames can only hold what is cheap to move", () => {
    // One movement, what goes on until it is told to stop, and the two that turn in the rotary press.
    expect(source.match(/\.animate\(/g)).toHaveLength(4);
    const frame = /export type Frame = \{([^}]*)\}/.exec(source)?.[1] ?? "";
    expect([...frame.matchAll(/^\s*(\w+)\?:/gm)].map((field) => field[1])).toEqual([
      "transform",
      "opacity",
      "clipPath",
      "offset",
      "easing",
    ]);
  });
});
