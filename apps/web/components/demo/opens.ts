// How Feed opens, in a journey: drawn on the page itself and by the journey's clock, so that it stands
// still at a touch like everything else. (Started from its icon it is drawn by a worker: see
// lib/edition/opening.ts.)
import { drawOpening, OPENING_MS } from "@feed/press/opening";

export async function opens(): Promise<void> {
  const stage = document.querySelector(".stage") as HTMLElement;
  const style = getComputedStyle(document.querySelector(".write-sheet") as Element);
  const [paper, ink, spot] = ["--paper", "--ink", "--spot"].map((name) =>
    style.getPropertyValue(name),
  ) as [string, string, string];
  const canvas = document.createElement("canvas");
  canvas.className = "opening";
  // (Under the bar, which is not Feed's.)
  canvas.style.zIndex = "6";
  const [width, height, dense] = [innerWidth, innerHeight, Math.min(2, devicePixelRatio || 1)];
  Object.assign(canvas, { width: width * dense, height: height * dense });
  const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
  stage.append(canvas);
  await new Promise<void>((done) => {
    const began = performance.now();
    const draw = () => {
      const ms = performance.now() - began;
      pen.setTransform(dense, 0, 0, dense, 0, 0);
      pen.clearRect(0, 0, width, height);
      drawOpening(pen, ms, { width, height }, { paper, ink, spot });
      if (ms < OPENING_MS) requestAnimationFrame(draw);
      else done();
    };
    draw();
  });
  canvas.remove();
}
