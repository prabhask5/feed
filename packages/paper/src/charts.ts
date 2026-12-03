// Chart primitives, drawn rather than plotted: hatched pencil columns, an inked line,
// graphite heat cells and a clock dial.
import { rectangle, type Point } from "./geometry.ts";
import { crossHatch, hatch } from "./fills.ts";
import { curve, ellipse, line, polyline } from "./stroke.ts";

export interface Drawn {
  /** Outlines: stroke these. */
  outline: string;
  /** Shading: stroke these lighter. */
  shade: string;
}

/** A column per value, each hatched. Values are scaled to the tallest. */
export function bars(
  values: readonly number[],
  options: {
    width: number;
    height: number;
    seed: number;
    gap?: number;
    /**
     * The column that is still being drawn (a year not yet over): its outline goes up and
     * part of the way across and stops, and its shading has not reached the top.
     */
    open?: number;
  },
): Drawn & { columns: { x: number; width: number; height: number }[] } {
  const { width, height, seed, gap = 0.3, open } = options;
  const top = Math.max(1, ...values);
  const step = width / values.length;
  const columns = values.map((value, i) => ({
    x: step * i + (step * gap) / 2,
    width: step * (1 - gap),
    height: (value / top) * (height - 4),
  }));
  let outline = line([0, height], [width, height], { seed, tool: "pencil" });
  let shade = "";
  columns.forEach((c, i) => {
    if (c.height < 0.5) return;
    const y = height - c.height;
    if (i === open) {
      // The pencil has gone up the side and is on its way across.
      outline += polyline(
        [
          [c.x, height],
          [c.x, y],
          [c.x + c.width * 0.55, y],
        ],
        { seed: seed + i * 31 + 1, tool: "pencil" },
      );
      const shaded = c.height * 0.6;
      if (shaded >= 3)
        shade += hatch(rectangle(c.x, height - shaded, c.width, shaded), {
          seed: seed + i * 31 + 2,
          angle: i % 2 ? -52 : -40,
          gap: 3.5,
        });
      return;
    }
    outline += polyline(
      [
        [c.x, height],
        [c.x, y],
        [c.x + c.width, y],
        [c.x + c.width, height],
      ],
      { seed: seed + i * 31 + 1, tool: "pencil" },
    );
    shade += hatch(rectangle(c.x, y, c.width, c.height), {
      seed: seed + i * 31 + 2,
      angle: i % 2 ? -52 : -40,
      gap: 3.5,
    });
  });
  return { outline, shade, columns };
}

/** One inked line through the values, left to right. */
export function trend(
  values: readonly number[],
  options: { width: number; height: number; seed: number },
): string {
  const { width, height, seed } = options;
  const top = Math.max(1, ...values);
  const points = values.map((value, i): Point => [
    (width * i) / Math.max(1, values.length - 1),
    height - 2 - (value / top) * (height - 4),
  ]);
  return curve(points, { seed, tool: "ink", roughness: 0.4 });
}

/**
 * A grid of cells shaded by level, 0 (empty, a dot) to 4 (darkest): graphite density stands
 * in for colour. Cells run left to right, then down; a negative level leaves a cell out.
 */
export function heat(
  levels: readonly number[],
  options: { columns: number; cell: number; gap?: number; seed: number },
): Drawn {
  const { columns, cell, gap = 2, seed } = options;
  let outline = "";
  let shade = "";
  levels.forEach((level, i) => {
    const x = (i % columns) * (cell + gap);
    const y = Math.floor(i / columns) * (cell + gap);
    const box = rectangle(x, y, cell, cell);
    const s = seed + i * 17;
    if (level < 0) return;
    if (level === 0) {
      outline += `M${x + cell / 2} ${y + cell / 2}h0`;
      return;
    }
    const fill = level >= 4 ? crossHatch : hatch;
    shade += fill(box, {
      seed: s,
      gap: [0, 4.2, 2.8, 1.9, 2.2][level] ?? 2,
      angle: -45,
      roughness: 0.3,
    });
  });
  return { outline, shade };
}

/** A clock face with a spoke per value: when in the day the thoughts came. */
export function dial(values: readonly number[], options: { size: number; seed: number }): Drawn {
  const { size, seed } = options;
  const c = size / 2;
  const inner = size * 0.16;
  const reach = size * 0.5 - inner - 2;
  const top = Math.max(1, ...values);
  let shade = "";
  values.forEach((value, i) => {
    if (value <= 0) return;
    const angle = (i / values.length) * Math.PI * 2 - Math.PI / 2;
    const r = inner + (value / top) * reach;
    shade += line(
      [c + Math.cos(angle) * inner, c + Math.sin(angle) * inner],
      [c + Math.cos(angle) * r, c + Math.sin(angle) * r],
      { seed: seed + i, tool: "pencil", passes: 2 },
    );
  });
  return { outline: ellipse(c, c, inner - 2, inner - 2, { seed, tool: "pencil" }), shade };
}
