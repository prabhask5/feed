"use client";

// A drawing made in an earlier Feed (spec 23): it is the picture of its story. Its strokes come
// from the device, or from the server the first time they are looked at here.
import { useEffect, useState } from "react";
import type { Drawing as Strokes } from "@feed/ink";
import { drawingOf } from "@/lib/client/sketches";

export function Drawing({ id, className }: { id: string; className: string }) {
  const [drawing, setDrawing] = useState<Strokes | null>();
  useEffect(() => {
    let wanted = true;
    void drawingOf(id).then((made) => wanted && setDrawing(made));
    return () => {
      wanted = false;
    };
  }, [id]);
  return (
    <div
      className={`drawing ${className}`}
      data-solid
      data-waits={drawing === undefined ? "" : undefined}
    >
      {drawing ? (
        <svg
          viewBox={`0 0 ${drawing.width} ${drawing.height}`}
          role="img"
          aria-label="A drawing"
          focusable="false"
        >
          {drawing.paths.map((path, i) => (
            <path
              key={i}
              d={path.d}
              opacity={path.opacity === 1 ? undefined : path.opacity}
              className={`stroke-${path.ink}`}
            />
          ))}
        </svg>
      ) : drawing === null ? (
        <p className="byline">A drawing. It comes when there is signal.</p>
      ) : null}
    </div>
  );
}
