// The two things on a page that are drawn and not laid out: the picture and the crossword. Each
// is a canvas that knows how to draw itself, so a movement can ink it, copy it, or draw its copy
// again in other colours.
import { type Draw } from "./motion.ts";

type Maker = (canvas: HTMLCanvasElement) => Draw;
const makers = new WeakMap<HTMLCanvasElement, Maker>();
/** What each canvas has all of on it: at which size, and in which colours. */
const whole = new WeakMap<HTMLCanvasElement, string>();
const lookOf = (canvas: HTMLCanvasElement): string =>
  [
    canvas.clientWidth,
    canvas.clientHeight,
    colourOf(canvas, "ink"),
    colourOf(canvas, "paper"),
  ].join();

/** Says how a canvas is drawn. Its size and colours are read when a drawing starts. */
export function drawsWith(canvas: HTMLCanvasElement, make: Maker): void {
  makers.set(canvas, make);
  whole.delete(canvas);
}

/** A drawing of the canvas as it now is, or nothing for one that is hidden or unknown. */
export function drawingOf(canvas: HTMLCanvasElement, like = canvas): Draw | undefined {
  let make = makers.get(like);
  let draw = canvas.clientWidth > 0 ? make?.(canvas) : undefined;
  if (!draw) return undefined;
  whole.delete(canvas);
  return (progress) => {
    // What there is to draw may be another by now, as when a year is still being brought in: what it
    // was would end up over what it is.
    const now = makers.get(like);
    if (now && now !== make) draw = (make = now)(canvas);
    draw?.(progress);
    if (progress === 1) whole.set(canvas, lookOf(canvas));
    else whole.delete(canvas);
  };
}

/** Draws all of a canvas, unless all of it is there as it should be. */
export function inkWhole(canvas: HTMLCanvasElement): void {
  if (canvas.clientWidth > 0 && whole.get(canvas) !== lookOf(canvas)) drawingOf(canvas)?.(1);
}

/** Inks every canvas in `root`, all at once. */
export function ink(root: Element): void {
  for (const canvas of root.querySelectorAll("canvas")) inkWhole(canvas);
}

/** Two pixels to a point: finer than that, a dot of a halftone looks the same. */
const DENSITY = 2;

/** Sizes a canvas to its box and gives what to draw with, in points. */
export function sheetOf(
  canvas: HTMLCanvasElement,
  height = canvas.clientHeight,
): {
  g: CanvasRenderingContext2D;
  width: number;
  height: number;
  colour: (name: string) => string;
} {
  const width = canvas.clientWidth;
  canvas.width = Math.round(width * DENSITY);
  canvas.height = Math.round(height * DENSITY);
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;
  g.setTransform(DENSITY, 0, 0, DENSITY, 0, 0);
  return { g, width, height, colour: (name) => colourOf(canvas, name) };
}

/** What a colour of the paper comes to here: `light-dark()` is only decided in a property. */
function colourOf(element: HTMLElement, name: string): string {
  const was = element.style.color;
  element.style.color = `var(--${name})`;
  const colour = getComputedStyle(element).color;
  element.style.color = was;
  return colour;
}
