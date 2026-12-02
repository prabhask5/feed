"use client";

// A sketch as it is shown (spec 09): the outlines of its strokes as SVG, each in one of the
// five inks, which have a night value of their own. Never a live canvas.
import { memo, useEffect, useState } from "react";
import type { Drawing } from "@feed/ink";
import { drawingOf } from "@/lib/client/sketches";

/** A drawing on its sheet. The box it sits in gives it its height; its shape gives it its width. */
export const DrawingArt = memo(function DrawingArt({
  drawing,
  label = "A sketch",
}: {
  drawing: Drawing;
  label?: string;
}) {
  return (
    <svg
      className="drawn"
      viewBox={`0 0 ${drawing.width} ${drawing.height}`}
      preserveAspectRatio="xMinYMid meet"
      role="img"
      aria-label={label}
      focusable="false"
    >
      {drawing.paths.map((path, i) => (
        <path
          key={i}
          d={path.d}
          opacity={path.opacity === 1 ? undefined : path.opacity}
          style={{ fill: `var(--sketch-${path.ink})` }}
        />
      ))}
    </svg>
  );
});

/** A thought's sketch in the feed: its room is there from the start, and the drawing comes into it. */
export function Drawn({ id }: { id: string }) {
  const [drawing, setDrawing] = useState<Drawing | null>();
  useEffect(() => {
    let wanted = true;
    void drawingOf(id).then((made) => wanted && setDrawing(made));
    return () => {
      wanted = false;
    };
  }, [id]);
  return (
    <div className="sketch-art sketch-drawn">
      {drawing ? (
        <DrawingArt drawing={drawing} />
      ) : drawing === null ? (
        <span className="sketch-away">a sketch, not on this device yet</span>
      ) : null}
    </div>
  );
}
