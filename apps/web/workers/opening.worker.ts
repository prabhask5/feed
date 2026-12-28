// Draws how Feed opens, beside the page: the page starts meanwhile, and neither waits for the other.
import { drawOpening, OPENING_MS, type OpeningColours } from "@feed/press/opening";

interface Told {
  canvas: OffscreenCanvas;
  width: number;
  height: number;
  /** Pixels to a point. */
  dense: number;
  colours: OpeningColours;
}

self.addEventListener("message", ({ data }: MessageEvent<Told>) => {
  const { canvas, dense, colours, ...size } = data;
  canvas.width = Math.round(size.width * dense);
  canvas.height = Math.round(size.height * dense);
  const pen = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
  let began: number | undefined;
  const draw = (now: number) => {
    began ??= now;
    pen.setTransform(dense, 0, 0, dense, 0, 0);
    pen.clearRect(0, 0, size.width, size.height);
    drawOpening(pen, now - began, size, colours);
    // The first is told of, since until then the page is covered; and the last.
    if (now === began) self.postMessage("drawn");
    if (now - began < OPENING_MS) requestAnimationFrame(draw);
    else self.postMessage("over");
  };
  requestAnimationFrame(draw);
});
