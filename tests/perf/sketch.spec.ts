// Drawing against the budgets of spec 17, on the pad itself (`/design/pad`): the stroke in
// hand is on screen at the frame after the pointer moved, and a stroke of 2,000 points never
// holds the main thread for longer than a frame.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { fromRoot } from "../support/paths.ts";

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  frames: { sketchLatencyFrames: number; longTaskInteractionMs: number; longTaskMs: number };
};
const results: Record<string, number> = {};
test.afterEach(() => {
  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(file, `${JSON.stringify({ ...before, ...results }, null, 2)}\n`);
});

test("a stroke of 2,000 points: on screen within a frame, and no task longer than a frame", async ({
  page,
}) => {
  await page.goto("/design/pad");
  const live = page.getByRole("img", { name: /^The sketch: / });
  await expect(live).toBeVisible();
  const measured = await live.evaluate(async (el) => {
    const canvas = el as HTMLCanvasElement;
    const box = canvas.getBoundingClientRect();
    const context = canvas.getContext("2d")!;
    let longest = 0;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) longest = Math.max(longest, entry.duration);
    });
    observer.observe({ type: "longtask" });
    const at = (type: string, fx: number, fy: number) =>
      canvas.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 1,
          pointerType: "pen",
          pressure: 0.6,
          clientX: box.left + fx * box.width,
          clientY: box.top + fy * box.height,
        }),
      );
    // A spiral from the middle of the sheet: 2,000 places, four to a frame, as a pen at 240 Hz gives them.
    const place = (i: number): [number, number] => {
      const turn = i / 40;
      const r = 0.02 + (0.4 * i) / 2000;
      return [0.5 + r * Math.cos(turn), 0.5 + r * Math.sin(turn)];
    };
    at("pointerdown", ...place(0));
    let [input, draw, late, frames] = [0, 0, 0, 0];
    for (let i = 1; i < 2000; i += 4) {
      // The pad asks for its frame when the pointer moves. A frame asked for before that
      // runs before the pad's, and one asked for after runs after: the time between the two
      // is what drawing the stroke in hand cost.
      let before = 0;
      const first = new Promise<void>((resolve) =>
        requestAnimationFrame(() => {
          before = performance.now();
          resolve();
        }),
      );
      const start = performance.now();
      for (let k = i; k < i + 4 && k < 2000; k++) at("pointermove", ...place(k));
      input = Math.max(input, performance.now() - start);
      const after = await new Promise<number>((resolve) =>
        requestAnimationFrame(() => resolve(performance.now())),
      );
      await first;
      draw = Math.max(draw, after - before);
      frames++;
      // At that frame the stroke has reached where the pointer was two places ago (its very tip tapers).
      const [fx, fy] = place(Math.min(1999, i + 3) - 2);
      // (Looked for in the few pixels about that place: a pencil line is thin.)
      const about = context.getImageData(
        Math.round(fx * canvas.width) - 3,
        Math.round(fy * canvas.height) - 3,
        7,
        7,
      ).data;
      let alpha = 0;
      for (let a = 3; a < about.length; a += 4) alpha += about[a] as number;
      // (Not at the first two frames: a pencil stroke shorter than its taper is hardly a mark yet.)
      if (!alpha && i > 5) late++;
    }
    const start = performance.now();
    at("pointerup", ...place(1999));
    const finish = performance.now() - start;
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { input, draw, finish, late, frames, longest };
  });
  await expect(live).toHaveAccessibleName("The sketch: 1 stroke");

  results.sketchLatencyFrames = measured.late === 0 ? 1 : 2;
  results.sketchStrokeInputMs = Math.round(measured.input * 10) / 10;
  results.sketchStrokeDrawMs = Math.round(measured.draw * 10) / 10;
  results.sketchStrokeFinishMs = Math.round(measured.finish * 10) / 10;
  expect(measured.frames).toBe(500);
  expect(measured.late, "frames at which the stroke was not yet where the pointer had been").toBe(
    0,
  );
  expect(results.sketchLatencyFrames).toBeLessThanOrEqual(budgets.frames.sketchLatencyFrames);
  for (const task of [measured.input, measured.draw, measured.finish]) {
    expect(task).toBeLessThanOrEqual(budgets.frames.longTaskInteractionMs);
  }
  expect(measured.longest).toBeLessThanOrEqual(budgets.frames.longTaskMs);
});
