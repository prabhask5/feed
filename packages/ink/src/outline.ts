// From a stroke to its shape (spec 09): the outline of a line whose width follows the
// pressure it was drawn with, as an SVG path. The same outline is filled on the pad's canvas
// while drawing and drawn as SVG in the feed, so a sketch looks the same in both.
import { getStroke } from "perfect-freehand";
import { type Aspect, SHEET, type Sketch, type Stroke, type Tool } from "./model.ts";

/** How each tool answers pressure, and how it is laid on the paper. */
export const TOOL_LOOK: Record<
  Tool,
  { thinning: number; smoothing: number; streamline: number; opacity: number; taper: number }
> = {
  // Graphite: answers pressure strongly, a soft edge, thin where it starts and stops.
  pencil: { thinning: 0.65, smoothing: 0.5, streamline: 0.45, opacity: 0.9, taper: 12 },
  // Ink: crisp, thinner under a light hand.
  pen: { thinning: 0.45, smoothing: 0.55, streamline: 0.5, opacity: 1, taper: 4 },
  // Marker: flat, the same width whatever the pressure, and a little see-through.
  marker: { thinning: 0, smoothing: 0.6, streamline: 0.4, opacity: 0.55, taper: 0 },
};

/** The outline of a stroke as points around it, in sketch units. `last`: the stroke is finished. */
export function strokeOutline(
  stroke: Pick<Stroke, "tool" | "size" | "points">,
  last = true,
): number[][] {
  const look = TOOL_LOOK[stroke.tool];
  return getStroke(
    stroke.points.map(([x, y, pressure]) => [x, y, pressure]),
    {
      size: stroke.size,
      thinning: look.thinning,
      smoothing: look.smoothing,
      streamline: look.streamline,
      simulatePressure: false,
      last,
      start: { taper: look.taper },
      end: { taper: look.taper },
    },
  );
}

const round = (n: number) => Math.round(n * 10) / 10;

/** An outline as SVG path data: a closed curve through the midpoints of its points. */
export function outlinePath(outline: number[][]): string {
  if (outline.length < 3) return "";
  const first = outline[0] as number[];
  let d = `M${round(first[0] as number)} ${round(first[1] as number)}Q`;
  for (let i = 0; i < outline.length; i++) {
    const [a, b] = [outline[i] as number[], outline[(i + 1) % outline.length] as number[]];
    d += `${round(a[0] as number)} ${round(a[1] as number)} ${round(((a[0] as number) + (b[0] as number)) / 2)} ${round(((a[1] as number) + (b[1] as number)) / 2)} `;
  }
  return `${d.trimEnd()}Z`;
}

export const strokePath = (stroke: Stroke): string => outlinePath(strokeOutline(stroke));

/** A sketch ready to be drawn: its sheet, and each stroke as a path in one of the five inks. */
export interface Drawing {
  aspect: Aspect;
  width: number;
  height: number;
  /** `grain`: drawn in graphite, whose grain shows the paper through it. */
  paths: { d: string; ink: number; opacity: number; grain?: true }[];
}

export function drawing(sketch: Sketch): Drawing {
  const [width, height] = SHEET[sketch.aspect];
  return {
    aspect: sketch.aspect,
    width,
    height,
    paths: sketch.strokes
      .map((stroke) => ({
        d: strokePath(stroke),
        ink: stroke.ink,
        opacity: TOOL_LOOK[stroke.tool].opacity,
        ...(stroke.tool === "pencil" ? { grain: true as const } : {}),
      }))
      .filter((path) => path.d !== ""),
  };
}
