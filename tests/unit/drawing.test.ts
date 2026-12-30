// What is drawn on a page and not laid out (spec 23): the picture and the crossword.
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawingOf, drawsWith } from "../../packages/press/src/drawing.ts";

afterEach(() => vi.unstubAllGlobals());

describe("a drawing", () => {
  it("ends on what there is to draw by then, and not on what there was when it began", () => {
    vi.stubGlobal("getComputedStyle", () => ({ color: "black" }));
    const canvas = {
      clientWidth: 300,
      clientHeight: 200,
      style: { color: "" },
    } as unknown as HTMLCanvasElement;
    const seen: string[] = [];
    const as = (what: string) => () => (progress: number) => seen.push(`${what} ${progress}`);
    drawsWith(canvas, as("half of the year"));
    const draw = drawingOf(canvas);
    draw?.(0.5);
    drawsWith(canvas, as("the year"));
    draw?.(0.8);
    draw?.(1);
    expect(seen).toEqual(["half of the year 0.5", "the year 0.8", "the year 1"]);
  });
});
