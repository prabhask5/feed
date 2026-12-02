// The difference between two versions of a thought (spec 08).
import { describe, expect, it } from "vitest";
import { diffWords } from "@feed/shared/diff";

const text = (pieces: ReturnType<typeof diffWords>, kinds: string[]) =>
  pieces
    .filter((piece) => kinds.includes(piece.kind))
    .map((piece) => piece.text)
    .join("");

describe("the difference between two versions", () => {
  const CASES: [before: string, after: string, gone: string[], came: string[]][] = [
    ["The heron was back on the weir.", "The heron was back on the weir.", [], []],
    [
      "The heron was back on the weir.",
      "The heron was back on the weir today.",
      ["weir."],
      ["weir today."],
    ],
    [
      "A paper boat in the gutter.",
      "A paper boat in the gutter, still going.",
      ["gutter."],
      ["gutter, still going."],
    ],
    ["Soup weather.", "", ["Soup weather."], []],
    ["", "Soup weather.", [], ["Soup weather."]],
    ["one two three four", "one three four five", ["two "], [" five"]],
    ["line one\nline two", "line one\nline 2", ["two"], ["2"]],
  ];
  it.each(CASES)("%j → %j", (before, after, gone, came) => {
    const pieces = diffWords(before, after);
    // Put back together, the pieces are the two versions, to the character.
    expect(text(pieces, ["same", "gone"])).toBe(before);
    expect(text(pieces, ["same", "new"])).toBe(after);
    expect(pieces.filter((piece) => piece.kind === "gone").map((piece) => piece.text)).toEqual(
      gone,
    );
    expect(pieces.filter((piece) => piece.kind === "new").map((piece) => piece.text)).toEqual(came);
    // And no two pieces of a kind are side by side.
    pieces.forEach((piece, i) => expect(piece.kind).not.toBe(pieces[i + 1]?.kind));
  });

  it("is quick for the longest thought there can be", () => {
    const long = Array.from({ length: 3000 }, (_, i) => `word${i % 97}`).join(" ");
    const started = performance.now();
    const pieces = diffWords(long, long.replace(/word5 /g, "five "));
    expect(text(pieces, ["same", "gone"])).toBe(long);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
