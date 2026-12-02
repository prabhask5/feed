"use client";

// A sketch as the drawing engine keeps and draws it: written down, read back, and drawn as
// outlines in the five inks, at the size of the feed and larger. By night the inks are the
// night's own.
import { useMemo } from "react";
import { decodeSketch, drawing, encodeSketch, quantize, type Sketch } from "@feed/ink";
import { DrawingArt } from "@/components/feed/drawn";
import { SketchPad } from "@/components/journal/sketch-pad";
import { DESIGN_SKETCH } from "@/lib/design/drawing";

const TOOLS = ["pencil", "pen", "marker"] as const;

/** Each tool in each ink: a line that is pressed harder as it goes. */
const SWATCHES: Sketch = {
  aspect: "landscape",
  strokes: TOOLS.flatMap((tool, row) =>
    [0, 1, 2, 3, 4].map((ink) => ({
      tool,
      ink,
      size: tool === "marker" ? 40 : 22,
      points: Array.from({ length: 30 }, (_, i) =>
        quantize(
          40 + ink * 190 + i * 5,
          140 + row * 220 + Math.sin(i / 4) * 30,
          0.1 + (i / 30) * 0.85,
          i * 10,
        ),
      ),
    })),
  ),
};

export function DrawingSpecimen() {
  // Through its written form and back, as a sketch from the server would come.
  const text = useMemo(() => encodeSketch(DESIGN_SKETCH), []);
  const sketch = useMemo(() => drawing(decodeSketch(text)), [text]);
  const swatches = useMemo(() => drawing(SWATCHES), []);
  return (
    <div className="drawing-specimen">
      <h1 className="screen-title">A drawing</h1>
      <p className="quiet">
        {DESIGN_SKETCH.strokes.length} strokes, written down in{" "}
        {text.length.toLocaleString("en-GB")} characters.
      </p>
      <div className="sketch-art sketch-drawn">
        <DrawingArt drawing={sketch} label="A house under the sun, as in the feed" />
      </div>
      <div className="sketch-large">
        <DrawingArt drawing={sketch} label="The same, at full size" />
      </div>
      <h2 className="screen-title">Tools and inks</h2>
      <div className="sketch-large">
        <DrawingArt drawing={swatches} label="Pencil, pen and marker in the five inks" />
      </div>
    </div>
  );
}

const nobody = () => {};

/** The pad itself, as it is under the composer: to be drawn on, and measured (spec 17). */
export function PadSpecimen() {
  return (
    <div className="sketchpad">
      <h1 className="screen-title">The pad</h1>
      <SketchPad onChange={nobody} />
    </div>
  );
}
