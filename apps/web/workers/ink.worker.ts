// The drawing engine off the main thread (spec 09): a sketch is written down here when it is
// stamped, and read here when it is shown, either as the paths that draw it or as its strokes
// (to be watched being drawn again). A sketch never changes, so each is read once.
/// <reference lib="webworker" />
import { decodeSketch, drawing, encodeSketch, type Drawing, type Sketch } from "@feed/ink";

type Ask =
  | { id: string; kind: "draw"; data: string }
  | { id: string; kind: "strokes"; data: string }
  | { id: string; kind: "write"; sketch: Sketch };
export type InkAnswer = {
  id: string;
  drawing?: Drawing | null;
  sketch?: Sketch | null;
  data?: string;
};

self.addEventListener("message", (event: MessageEvent<Ask>) => {
  const ask = event.data;
  const answer: InkAnswer = { id: ask.id };
  try {
    if (ask.kind === "write") answer.data = encodeSketch(ask.sketch);
    else if (ask.kind === "strokes") answer.sketch = decodeSketch(ask.data);
    else answer.drawing = drawing(decodeSketch(ask.data));
  } catch {
    // A sketch written by an edition newer than this one, or damaged: there is nothing to draw.
    if (ask.kind === "strokes") answer.sketch = null;
    else if (ask.kind === "draw") answer.drawing = null;
  }
  self.postMessage(answer);
});
