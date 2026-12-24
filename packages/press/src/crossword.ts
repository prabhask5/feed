// The year as a crossword: a square a day, 21 across. A day with a thought in it is white, a
// quiet one black, and today is in the day's ink.
import { sheetOf } from "./drawing.ts";
import { type Draw } from "./motion.ts";

export const ACROSS = 21;

export type Square = "written" | "quiet" | "today";

/** Draws the grid, and inks its squares from the corner out. */
export function crossword(canvas: HTMLCanvasElement, squares: readonly Square[]): Draw {
  const down = Math.ceil(squares.length / ACROSS);
  const side = canvas.clientWidth / ACROSS;
  const { g, width, height, colour } = sheetOf(canvas, side * down);
  const fill = { written: colour("square"), quiet: colour("quiet"), today: colour("spot") };
  const line = colour("grid");
  const along = (from: number, to: number, end: number) =>
    Math.min(end - 0.5, Math.max(0.5, from * to));

  return (progress) => {
    g.clearRect(0, 0, width, height);
    squares.forEach((square, i) => {
      const x = i % ACROSS;
      const y = Math.floor(i / ACROSS);
      const inked = Math.max(0, Math.min(1, (progress * 1.5 - (x + y) / (ACROSS + down)) * 2.4));
      if (inked === 0) return;
      const size = (side + 0.3) * (1 - (1 - inked) ** 3);
      g.fillStyle = fill[square];
      g.fillRect(x * side + (side - size) / 2, y * side + (side - size) / 2, size, size);
    });
    g.strokeStyle = line;
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i <= ACROSS; i++) {
      const x = along(i, side, width);
      g.moveTo(x, 0);
      g.lineTo(x, height);
    }
    for (let i = 0; i <= down; i++) {
      const y = along(i, side, height);
      g.moveTo(0, y);
      g.lineTo(width, y);
    }
    g.stroke();
  };
}
