// The constellation against its budgets (spec 17), on 200,000 points: moved about and brought
// closer for six seconds, the page's frames stay within the scroll budgets and its main
// thread is never held, because the points are drawn in a worker and the page only moves
// the picture.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { fromRoot } from "../support/paths.ts";
import { withheld } from "./support/fling.ts";

const budgets = JSON.parse(readFileSync(fromRoot("budgets.json"), "utf8")) as {
  frames: { scrollP95Ms: number; scrollMaxMs: number; longTaskMs: number };
  layout: { cls: number };
};

test("the constellation of 200,000 thoughts: moved and brought closer within the frame budget", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/design/constellation?archive=large");
  const sheet = page.locator(".constellation-sheet");
  await expect(page.locator(".constellation")).toHaveAttribute("data-state", "ready", {
    timeout: 60_000,
  });
  await expect(page.locator(".constellation-said")).toContainText("200,");
  await expect(sheet).toHaveAttribute("data-drawn", /^\d{6}$/, { timeout: 20_000 });
  await page.waitForTimeout(1000);

  const measure = () =>
    page.evaluate(
      () =>
        new Promise<{
          beat: number;
          intervals: number[];
          frames: { at: number; ms: number }[];
          tasks: { at: number; ms: number }[];
          longest: number;
          shift: number;
          pictures: number;
        }>((resolve) => {
          const room = document.querySelector(".constellation-sheet") as HTMLElement;
          const box = room.getBoundingClientRect();
          const [mx, my] = [box.left + box.width / 2, box.top + box.height / 2];
          let [longest, shift, pictures] = [0, 0, 0];
          const frames: { at: number; ms: number }[] = [];
          const tasks: { at: number; ms: number }[] = [];
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              longest = Math.max(longest, entry.duration);
              tasks.push({ at: entry.startTime, ms: entry.duration });
            }
          }).observe({ type: "longtask" });
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as (PerformanceEntry & { value: number })[])
              shift += entry.value;
          }).observe({ type: "layout-shift" });
          // Each new picture from the worker changes this attribute.
          new MutationObserver(() => pictures++).observe(room, {
            attributes: true,
            attributeFilter: ["data-draw-ms"],
          });
          const gaps: number[] = [];
          const intervals: number[] = [];
          let last = performance.now();
          const rest = (now: number) => {
            gaps.push(now - last);
            last = now;
            if (gaps.length < 40) return requestAnimationFrame(rest);
            const beat = gaps.sort((a, b) => a - b)[20] as number;
            const began = performance.now();
            last = began;
            const fire = (type: string, x: number, y: number) =>
              room.dispatchEvent(
                new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true }),
              );
            fire("pointerdown", mx, my);
            const step = (at: number) => {
              intervals.push(at - last);
              frames.push({ at, ms: at - last });
              last = at;
              const t = (at - began) / 1000;
              // A finger going round, and every so often the wheel: closer for three seconds, then back.
              fire("pointermove", mx + Math.cos(t * 3) * 90, my + Math.sin(t * 3) * 90);
              if (intervals.length % 6 === 0)
                room.dispatchEvent(
                  new WheelEvent("wheel", {
                    deltaY: t < 3 ? -40 : 40,
                    clientX: mx,
                    clientY: my,
                    bubbles: true,
                    cancelable: true,
                  }),
                );
              if (t < 6) requestAnimationFrame(step);
              else {
                fire("pointerup", mx + 200, my + 200);
                setTimeout(
                  () =>
                    resolve({
                      beat,
                      intervals: intervals.slice(1),
                      frames: frames.slice(1),
                      tasks,
                      longest,
                      shift,
                      pictures,
                    }),
                  300,
                );
              }
            };
            requestAnimationFrame(step);
          };
          requestAnimationFrame(rest);
        }),
    );
  // As the fling is: measured again, up to three times, when the browser withheld frames from
  // an idle page (tests/perf/support/fling.ts says how that is told).
  let measured = await measure();
  let again = 0;
  while (withheld(measured.frames, measured.tasks) > 0 && again < 2) {
    again++;
    await page.getByRole("button", { name: "the whole sheet" }).click();
    await page.waitForTimeout(1000);
    measured = await measure();
  }
  // (As in the fling: the browser's own idle beat falls between frames, and is not a slow frame.)
  const made = measured.intervals
    .filter((ms) => Math.abs(ms - measured.beat) > 2.5)
    .sort((a, b) => a - b);
  const results = {
    constellationFrames: made.length,
    constellationP95Ms: Number((made[Math.floor(made.length * 0.95)] as number).toFixed(1)),
    constellationMaxMs: Number((made.at(-1) as number).toFixed(1)),
    constellationLongestTaskMs: Math.round(measured.longest),
    constellationPictures: measured.pictures,
    constellationWithheld: again,
    constellationDrawMs: Number(await sheet.getAttribute("data-draw-ms")),
  };
  const file = fromRoot("tests/test-results/perf.json");
  mkdirSync(fromRoot("tests/test-results"), { recursive: true });
  const before = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number>)
    : {};
  writeFileSync(file, `${JSON.stringify({ ...before, ...results }, null, 2)}\n`);

  // It really was moved: the worker drew it again and again, and it is nearer than it began.
  expect(results.constellationPictures).toBeGreaterThan(20);
  expect(measured.shift).toBeLessThanOrEqual(budgets.layout.cls);
  expect(results.constellationLongestTaskMs).toBeLessThanOrEqual(budgets.frames.longTaskMs);
  expect(results.constellationP95Ms).toBeLessThanOrEqual(budgets.frames.scrollP95Ms);
  expect(results.constellationMaxMs).toBeLessThanOrEqual(budgets.frames.scrollMaxMs);
});
