// Reads a sketch off the main thread (spec 09): from its encoded strokes to the paths that
// draw it. A sketch never changes, so each is read once and the page keeps what comes back.
/// <reference lib="webworker" />
import { decodeSketch, drawing, type Drawing } from "@feed/ink";

self.addEventListener("message", (event: MessageEvent<{ id: string; data: string }>) => {
  const { id, data } = event.data;
  let drawn: Drawing | null = null;
  try {
    drawn = drawing(decodeSketch(data));
  } catch {
    // A sketch written by an edition newer than this one, or damaged: there is nothing to draw.
  }
  self.postMessage({ id, drawing: drawn });
});
