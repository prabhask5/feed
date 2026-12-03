"use client";

// A sketch as it is shown (spec 09): the outlines of its strokes as SVG, each in one of the
// five inks, which have a night value of their own. Never a live canvas.
import { memo, useEffect, useId, useRef, useState } from "react";
import { type Drawing, replay, SHEET, type Stroke, strokePath, TOOL_LOOK } from "@feed/ink";
import { drawingOf, sketchOf } from "@/lib/client/sketches";

/** A drawing on its sheet. The box it sits in gives it its height; its shape gives it its width. */
export const DrawingArt = memo(function DrawingArt({
  drawing,
  label = "A sketch",
}: {
  drawing: Drawing;
  label?: string;
}) {
  const id = useId();
  const grained = drawing.paths.some((path) => path.grain);
  return (
    <svg
      className="drawn"
      viewBox={`0 0 ${drawing.width} ${drawing.height}`}
      preserveAspectRatio="xMinYMid meet"
      role="img"
      aria-label={label}
      focusable="false"
    >
      {/* Graphite's grain (spec 09): the baked mask, laid over the pencil's strokes as a
          tile. A mask and not a filter: it is rastered with the drawing, once. */}
      {grained && (
        <defs>
          <pattern id={`${id}g`} width="256" height="256" patternUnits="userSpaceOnUse">
            <image href="/art/mask/grain.webp" width="256" height="256" />
          </pattern>
          <mask id={`${id}m`} style={{ maskType: "alpha" }}>
            <rect width={drawing.width} height={drawing.height} fill={`url(#${id}g)`} />
          </mask>
        </defs>
      )}
      {drawing.paths.map((path, i) => (
        <path
          key={i}
          d={path.d}
          opacity={path.opacity === 1 ? undefined : path.opacity}
          mask={path.grain ? `url(#${id}m)` : undefined}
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

/**
 * A sketch being drawn again (spec 09), at the pace it was drawn, or faster when that took
 * more than eight seconds. It runs once, when asked for, and can be stopped; with reduced
 * motion it is not offered.
 */
export function Redrawn({ id, onEnd }: { id: string; onEnd: () => void }) {
  const [drawing, setDrawing] = useState<Drawing>();
  const ended = useRef(onEnd);
  useEffect(() => {
    ended.current = onEnd;
  });
  useEffect(() => {
    let frame = 0;
    let wanted = true;
    void sketchOf(id).then((sketch) => {
      if (!wanted) return;
      if (!sketch) return ended.current();
      const again = replay(sketch);
      const [width, height] = SHEET[sketch.aspect];
      // A stroke that is finished is outlined once; only the one in hand is outlined each frame.
      const finished = new WeakMap<Stroke, string>();
      const started = performance.now();
      const step = (now: number) => {
        const elapsed = now - started;
        setDrawing({
          aspect: sketch.aspect,
          width,
          height,
          paths: again.at(elapsed).map((stroke) => {
            let d = finished.get(stroke);
            if (d === undefined) {
              d = strokePath(stroke);
              if (sketch.strokes.includes(stroke)) finished.set(stroke, d);
            }
            return { d, ink: stroke.ink, opacity: TOOL_LOOK[stroke.tool].opacity };
          }),
        });
        if (elapsed < again.duration) frame = requestAnimationFrame(step);
        else ended.current();
      };
      frame = requestAnimationFrame(step);
    });
    return () => {
      wanted = false;
      cancelAnimationFrame(frame);
    };
  }, [id]);
  return (
    <div className="sketch-art sketch-drawn">
      {drawing && <DrawingArt drawing={drawing} label="The sketch, being drawn again" />}
    </div>
  );
}
