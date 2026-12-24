// Drawings, off the main thread (spec 09): the strokes of one are read here into the paths that
// draw it. A drawing never changes, so each is read once.
/// <reference lib="webworker" />
import { decodeSketch, drawing, type Drawing } from "@feed/ink";

self.addEventListener("message", (event: MessageEvent<{ id: string; data: string }>) => {
  const { id, data } = event.data;
  let drawn: Drawing | null = null;
  try {
    drawn = drawing(decodeSketch(data));
  } catch {
    // Written by an edition newer than this one, or damaged: there is nothing to draw.
  }
  self.postMessage({ id, drawing: drawn });
});
