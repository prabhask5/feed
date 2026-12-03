// Sketches on the journal's page (spec 09): a drawing that is on the server is fetched when
// it is looked at, read off the main thread, and drawn as SVG in its inks.
import { readFileSync } from "node:fs";
import pg from "pg";
import type { Page } from "@playwright/test";
import { decodeSketch, encodeSketch } from "@feed/ink";
import { DESIGN_SKETCH } from "@web/lib/design/drawing.ts";
import { ensureSetup, signIn, stack } from "../support/journal.ts";
import { fromRoot } from "../support/paths.ts";
import { expect, test } from "./support/fixtures.ts";

const tokens = JSON.parse(readFileSync(fromRoot("packages/ui-tokens/tokens.json"), "utf8")) as {
  color: Record<"sketch-0", { day: string; night: string }>;
};
/** A colour as a browser reports it. */
const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

let db: pg.Client;
test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL });
  await ensureSetup(request);
  await request.dispose();
  db = new pg.Client({ connectionString: stack().databaseUrl });
  await db.connect();
});
test.beforeEach(async () => {
  await db.query("truncate fd_thoughts, fd_sketches, fd_tombstones, fd_applied_ops cascade");
  // A thought with a drawing and words, and one that is a drawing alone, made on another device.
  await db.query(
    `with owner as (select id from auth.users where email = 'owner@feed.local'),
          drawn as (insert into fd_sketches (id, user_id, data, aspect)
                    select gen_random_uuid(), owner.id, $1, 'landscape' from owner, generate_series(1, 2) returning id, user_id)
     insert into fd_thoughts (id, user_id, body, sketch_id, written_at, tz)
     select gen_random_uuid(), user_id, case when row_number() over () = 1 then 'The house, as I remember it.' else '' end, id,
            timestamptz '2026-04-02 10:00+00' - (row_number() over () || ' hours')::interval, 'UTC'
     from drawn`,
    [encodeSketch(DESIGN_SKETCH)],
  );
});
test.afterAll(() => db.end());

const days = (page: Page) => page.locator(".days");
async function open(page: Page): Promise<void> {
  await signIn(page);
  await page.goto("/");
  await expect(page.getByLabel("what’s on your mind")).toBeFocused();
  await expect(page.locator(".sync-note")).toHaveAttribute("data-state", "ready", {
    timeout: 30_000,
  });
}

test("a thought's sketch is drawn from its strokes, in its inks, in the room the feed kept for it", async ({
  page,
}) => {
  await open(page);
  const withWords = days(page).locator(".thought", { hasText: "The house, as I remember it." });
  const drawing = withWords.getByRole("img", { name: "A sketch" });
  await expect(drawing).toBeVisible();
  // One path for each stroke, each filled with one of the five inks, never a canvas.
  await expect(drawing.locator("path")).toHaveCount(DESIGN_SKETCH.strokes.length);
  const inks = await drawing
    .locator("path")
    .evaluateAll((paths) => paths.map((path) => (path as SVGPathElement).style.fill));
  expect(new Set(inks)).toEqual(
    new Set(DESIGN_SKETCH.strokes.map((stroke) => `var(--sketch-${stroke.ink})`)),
  );
  await expect(days(page).locator("canvas")).toHaveCount(0);
  // The sheet is landscape, and the box is the one the feed measures for a sketch.
  const box = await withWords.locator(".sketch-art").boundingBox();
  expect(Math.round(box!.height)).toBe(176);
  const shape = await drawing.boundingBox();
  expect(shape!.width / shape!.height).toBeCloseTo(1000 / 750, 1);
  // A drawing alone is a thought too.
  await expect(days(page).getByRole("img", { name: "A sketch" })).toHaveCount(2);

  // Fetched once and kept: opened again with no network, it is still drawn.
  await expect
    .poll(
      () =>
        page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
      { timeout: 30_000 },
    )
    .toBe("activated");
  await page.context().setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(
    days(page).getByRole("img", { name: "A sketch" }).first().locator("path"),
  ).toHaveCount(DESIGN_SKETCH.strokes.length);
  await page.context().setOffline(false);
});

test("by night the same sketch is in the night's inks; and it opens with its thought", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page);
  const drawing = days(page).getByRole("img", { name: "A sketch" }).first();
  await expect(drawing.locator("path").first()).toBeVisible();
  // The ink is a token, and the token has a night value: graphite, the first stroke's ink,
  // is the night's graphite and not the day's.
  const night = await drawing
    .locator("path")
    .first()
    .evaluate((path) => getComputedStyle(path).fill);
  expect(night).toBe(rgb(tokens.color["sketch-0"].night));
  expect(night).not.toBe(rgb(tokens.color["sketch-0"].day));

  await days(page)
    .locator(".thought", { hasText: "The house" })
    .getByRole("link", { name: "Open this thought" })
    .click();
  const sheet = page.getByRole("dialog", { name: "A thought" });
  await expect(sheet.getByRole("img", { name: "A sketch" }).locator("path")).toHaveCount(
    DESIGN_SKETCH.strokes.length,
  );
});

// ── drawing ──────────────────────────────────────────────────────────────────
const pad = (page: Page) => page.getByRole("img", { name: /^The sketch: / });
const strokes = (page: Page, n: number) =>
  expect(pad(page)).toHaveAccessibleName(
    n === 1 ? "The sketch: 1 stroke" : `The sketch: ${n} strokes`,
  );

/** Draws a line on the pad through places given as fractions of the sheet, as one kind of pointer would. */
async function line(
  page: Page,
  places: [number, number][],
  kind: "mouse" | "pen" | "touch" = "mouse",
  pointerId = 1,
): Promise<void> {
  await pad(page).evaluate(
    (canvas, { places, kind, pointerId }) => {
      const box = canvas.getBoundingClientRect();
      const at = (type: string, [fx, fy]: [number, number], pressure: number) =>
        canvas.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId,
            pointerType: kind,
            isPrimary: true,
            pressure,
            clientX: box.left + fx * box.width,
            clientY: box.top + fy * box.height,
          }),
        );
      at("pointerdown", places[0]!, 0.5);
      for (let i = 0; i < places.length - 1; i++) {
        const [a, b] = [places[i]!, places[i + 1]!];
        for (let k = 1; k <= 10; k++)
          at(
            "pointermove",
            [a[0] + ((b[0] - a[0]) * k) / 10, a[1] + ((b[1] - a[1]) * k) / 10],
            0.3 + 0.05 * k,
          );
      }
      at("pointerup", places.at(-1)!, 0);
    },
    { places, kind, pointerId },
  );
}
/** How much of the finished canvas has ink on it, and in what colour at a place on it. */
const inked = (page: Page, at: [number, number]) =>
  page
    .locator(".pad canvas")
    .first()
    .evaluate((el, [fx, fy]) => {
      const canvas = el as HTMLCanvasElement;
      const context = canvas.getContext("2d")!;
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let covered = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) covered++;
      const [r, g, b, a] = context.getImageData(
        Math.round(fx * canvas.width),
        Math.round(fy * canvas.height),
        1,
        1,
      ).data;
      return { covered, colour: a ? `rgb(${r}, ${g}, ${b})` : "none" };
    }, at);
const kept = async () => {
  const rows = (
    await db.query(
      "select s.data, s.aspect, t.body from fd_sketches s join fd_thoughts t on t.sketch_id = s.id where t.body like '%drawn here%' or t.body = '' order by t.written_at desc limit 1",
    )
  ).rows;
  return rows[0] && { ...rows[0], sketch: decodeSketch(rows[0].data) };
};

test("a sketch is drawn on the pad, stamped with no words, and is in the feed and on the server", async ({
  page,
}) => {
  await db.query("truncate fd_thoughts, fd_sketches, fd_tombstones, fd_applied_ops cascade");
  await open(page);
  await page.getByRole("button", { name: "sketch", exact: true }).click();
  await strokes(page, 0);
  expect((await inked(page, [0.5, 0.5])).covered).toBe(0);
  // The Stamp does nothing while there is neither a word nor a stroke.
  await page.getByRole("button", { name: "Stamp" }).click();
  await expect(days(page).locator(".thought")).toHaveCount(0);

  await line(page, [
    [0.2, 0.3],
    [0.8, 0.3],
  ]);
  await line(page, [
    [0.5, 0.2],
    [0.5, 0.8],
  ]);
  await strokes(page, 2);
  // On the finished canvas, in graphite, where the two lines cross.
  const drawn = await inked(page, [0.5, 0.3]);
  expect(drawn.covered).toBeGreaterThan(200);
  expect(drawn.colour).not.toBe("none");

  await page.getByRole("button", { name: "Stamp" }).click();
  await expect(days(page).getByRole("img", { name: "A sketch" }).locator("path")).toHaveCount(2);
  await expect(page.locator(".pad")).toHaveCount(0);
  await expect.poll(kept).toBeTruthy();
  const row = (await kept())!;
  expect(row).toMatchObject({ aspect: "square", body: "" });
  expect(
    row.sketch.strokes.map((s: { tool: string; ink: number; points: unknown[] }) => [
      s.tool,
      s.ink,
      s.points.length,
    ]),
  ).toEqual([
    ["pencil", 0, 11],
    ["pencil", 0, 11],
  ]);
  // Where it was drawn, to a tenth of a unit of a sheet of a thousand.
  expect(row.sketch.strokes[0].points[0].slice(0, 2)).toEqual([200, 300]);
  expect(row.sketch.strokes[0].points.at(-1).slice(0, 2)).toEqual([800, 300]);
});

test("tools and inks, undo and redo, and both erasers", async ({ page }) => {
  await db.query("truncate fd_thoughts, fd_sketches, fd_tombstones, fd_applied_ops cascade");
  await open(page);
  await page.getByRole("button", { name: "sketch", exact: true }).click();
  const tools = page.getByRole("toolbar", { name: "Drawing tools" });
  const inks = tools;
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();

  await line(page, [
    [0.1, 0.2],
    [0.9, 0.2],
  ]);
  await tools.getByRole("button", { name: "Ink pen" }).click();
  await inks.getByRole("button", { name: "ink blue" }).click();
  await line(page, [
    [0.1, 0.5],
    [0.9, 0.5],
  ]);
  await tools.getByRole("button", { name: "Marker" }).click();
  await inks.getByRole("button", { name: "ochre" }).click();
  await line(page, [
    [0.1, 0.8],
    [0.9, 0.8],
  ]);
  await strokes(page, 3);
  const all = (await inked(page, [0.5, 0.5])).covered;

  // Back a stroke, and forward again; drawing after going back leaves nothing to go forward to.
  await page.getByRole("button", { name: "Undo" }).click();
  await strokes(page, 2);
  expect((await inked(page, [0.5, 0.8])).colour).toBe("none");
  await page.getByRole("button", { name: "Redo" }).click();
  await strokes(page, 3);
  expect((await inked(page, [0.5, 0.5])).covered).toBe(all);
  await expect(page.getByRole("button", { name: "Redo" })).toBeDisabled();

  // The eraser that takes whole strokes: across the first line, and it is gone.
  await tools.getByRole("button", { name: "Eraser" }).click();
  await page.getByRole("button", { name: "erase whole strokes" }).click();
  await line(page, [
    [0.5, 0.1],
    [0.5, 0.3],
  ]);
  await strokes(page, 2);
  expect((await inked(page, [0.3, 0.2])).colour).toBe("none");
  // The one that rubs out: across the middle of the pen's line, which is then two.
  await page.getByRole("button", { name: "erase whole strokes" }).click();
  await line(page, [
    [0.5, 0.42],
    [0.5, 0.58],
  ]);
  await strokes(page, 3);
  expect((await inked(page, [0.5, 0.5])).colour).toBe("none");
  expect((await inked(page, [0.2, 0.5])).colour).not.toBe("none");
  // Rubbing out is a step that can be taken back.
  await page.getByRole("button", { name: "Undo" }).click();
  await strokes(page, 2);
  await page.getByRole("button", { name: "Redo" }).click();

  await page.getByLabel("what’s on your mind").fill("Three lines, drawn here.");
  await page.getByRole("button", { name: "Stamp" }).click();
  await expect.poll(kept).toBeTruthy();
  const { sketch } = (await kept())!;
  expect(sketch.strokes.map((s: { tool: string; ink: number }) => [s.tool, s.ink])).toEqual([
    ["pen", 2],
    ["pen", 2],
    ["marker", 4],
  ]);
  await expect(
    days(page)
      .locator(".thought", { hasText: "drawn here" })
      .getByRole("img", { name: "A sketch" })
      .locator("path"),
  ).toHaveCount(3);
});

test("the sheet's shape, a finger and a pen, and taps of two and three fingers", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "sketch", exact: true }).click();
  const shape = () => page.locator(".pad-sheet").evaluate((el) => el.clientWidth / el.clientHeight);
  expect(await shape()).toBeCloseTo(1, 1);
  await page.getByRole("button", { name: "landscape" }).click();
  expect(await shape()).toBeCloseTo(1000 / 750, 1);

  // A finger draws,
  await line(
    page,
    [
      [0.2, 0.2],
      [0.6, 0.2],
    ],
    "touch",
    11,
  );
  await strokes(page, 1);
  // and the shape is settled once something is drawn.
  await expect(page.getByRole("button", { name: "portrait" })).toHaveCount(0);
  // until a pen has drawn: after that a finger on the sheet is a palm.
  await line(
    page,
    [
      [0.2, 0.5],
      [0.6, 0.5],
    ],
    "pen",
    12,
  );
  await strokes(page, 2);
  await line(
    page,
    [
      [0.2, 0.8],
      [0.6, 0.8],
    ],
    "touch",
    13,
  );
  await strokes(page, 2);

  // Two fingers tapped take a stroke back; three put it forward.
  const tap = (fingers: number) =>
    pad(page).evaluate((canvas, count) => {
      const box = canvas.getBoundingClientRect();
      const finger = (type: string, id: number) =>
        canvas.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 20 + id,
            pointerType: "touch",
            clientX: box.left + 40 + id * 30,
            clientY: box.top + 40,
          }),
        );
      for (let id = 0; id < count; id++) finger("pointerdown", id);
      for (let id = 0; id < count; id++) finger("pointerup", id);
    }, fingers);
  await tap(2);
  await strokes(page, 1);
  await tap(3);
  await strokes(page, 2);
  // Two fingers moved apart enlarge the sheet, and draw nothing.
  await pad(page).evaluate((canvas) => {
    const box = canvas.getBoundingClientRect();
    const finger = (type: string, id: number, dx: number) =>
      canvas.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 30 + id,
          pointerType: "touch",
          clientX: box.left + box.width / 2 + dx,
          clientY: box.top + box.height / 2,
        }),
      );
    finger("pointerdown", 0, -20);
    finger("pointerdown", 1, 20);
    for (let d = 30; d <= 80; d += 10) {
      finger("pointermove", 0, -d);
      finger("pointermove", 1, d);
    }
    finger("pointerup", 0, -80);
    finger("pointerup", 1, 80);
  });
  await strokes(page, 2);
  expect(
    await page.locator(".pad-inner").evaluate((el) => (el as HTMLElement).style.transform),
  ).toMatch(/scale\(4\)$/);
});

test("the stroke in hand is on screen within a frame of the pointer moving", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "sketch", exact: true }).click();
  await strokes(page, 0);
  // A pointer stream at 240 Hz: four places a frame. After each, at the next frame, the live
  // canvas has ink where the pointer went.
  const late = await page
    .locator(".pad canvas")
    .nth(1)
    .evaluate(async (el) => {
      const canvas = el as HTMLCanvasElement;
      const box = canvas.getBoundingClientRect();
      const context = canvas.getContext("2d")!;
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
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      at("pointerdown", 0.1, 0.5);
      let missed = 0;
      for (let i = 1; i <= 60; i++) {
        const fx = 0.1 + i * 0.012;
        for (let k = 3; k >= 0; k--) at("pointermove", fx - k * 0.003, 0.5);
        await frame();
        // A little behind the pointer's last place: the tip of a stroke tapers.
        const [, , , alpha] = context.getImageData(
          Math.round((fx - 0.02) * canvas.width),
          Math.round(0.5 * canvas.height),
          1,
          1,
        ).data;
        // (On the first frame that place is before where the stroke began.)
        if (!alpha && i > 1) missed++;
      }
      at("pointerup", 0.9, 0.5);
      return missed;
    });
  expect(late).toBe(0);
  await strokes(page, 1);
});

test("a sketch can be watched being drawn again, at eight seconds at most, and stopped", async ({
  page,
}) => {
  await open(page);
  await days(page)
    .locator(".thought", { hasText: "The house" })
    .getByRole("link", { name: "Open this thought" })
    .click();
  const sheet = page.getByRole("dialog", { name: "A thought" });
  await expect(sheet.getByRole("img", { name: "A sketch" }).locator("path")).toHaveCount(
    DESIGN_SKETCH.strokes.length,
  );
  await sheet.getByRole("button", { name: "watch it drawn" }).click();
  const again = sheet.getByRole("img", { name: "The sketch, being drawn again" });
  // It begins with nothing and gains strokes as it goes.
  await expect.poll(() => again.locator("path").count()).toBeGreaterThan(0);
  expect(await again.locator("path").count()).toBeLessThan(DESIGN_SKETCH.strokes.length);
  await expect.poll(() => again.locator("path").count(), { timeout: 8000 }).toBeGreaterThan(4);
  // Stopped, it is the whole sketch again.
  await sheet.getByRole("button", { name: "stop" }).click();
  await expect(sheet.getByRole("img", { name: "A sketch" }).locator("path")).toHaveCount(
    DESIGN_SKETCH.strokes.length,
  );
  // Left alone it ends by itself: the drawing took nine seconds and a half, the replay takes eight.
  await sheet.getByRole("button", { name: "watch it drawn" }).click();
  const started = Date.now();
  await expect(sheet.getByRole("button", { name: "watch it drawn" })).toBeVisible({
    timeout: 12_000,
  });
  expect(Date.now() - started).toBeGreaterThan(6500);
  expect(Date.now() - started).toBeLessThan(11_000);
});

test("a sketch is saved from its thought as a PNG or an SVG, made on the device", async ({
  page,
}) => {
  await open(page);
  await days(page)
    .locator(".thought", { hasText: "The house" })
    .getByRole("link", { name: "Open this thought" })
    .click();
  const sheet = page.getByRole("dialog", { name: "A thought" });
  // Nothing is asked of the server for it: the strokes are on the device once drawn.
  await expect(sheet.getByRole("img", { name: "A sketch" }).locator("path")).toHaveCount(
    DESIGN_SKETCH.strokes.length,
  );
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  const saved = async (format: "PNG" | "SVG") => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      sheet.getByRole("button", { name: `save the drawing as ${format}` }).click(),
    ]);
    const chunks: Buffer[] = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
    return { name: download.suggestedFilename(), bytes: Buffer.concat(chunks) };
  };
  const svg = await saved("SVG");
  expect(svg.name).toMatch(/^sketch-\d{4}-\d{2}-\d{2}\.svg$/);
  const text = svg.bytes.toString("utf8");
  expect(text).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
  expect(text).toContain("<path d=");
  const [, width, height] = /viewBox="0 0 (\d+) (\d+)"/.exec(text) as RegExpExecArray;
  const png = await saved("PNG");
  expect(png.name).toMatch(/\.png$/);
  // A PNG, three times the sheet each way (its size is in the header, big-endian).
  expect(png.bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect([png.bytes.readUInt32BE(16), png.bytes.readUInt32BE(20)]).toEqual([
    Number(width) * 3,
    Number(height) * 3,
  ]);
  expect(png.bytes.length).toBeGreaterThan(500);
  expect(asked.filter((path) => path.startsWith("/api/"))).toEqual([]);
});

test("with reduced motion a sketch is shown as it is, and not drawn again", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await days(page)
    .locator(".thought", { hasText: "The house" })
    .getByRole("link", { name: "Open this thought" })
    .click();
  const sheet = page.getByRole("dialog", { name: "A thought" });
  await expect(sheet.getByRole("img", { name: "A sketch" }).locator("path")).toHaveCount(
    DESIGN_SKETCH.strokes.length,
  );
  await expect(sheet.getByRole("button", { name: "watch it drawn" })).toHaveCount(0);
});
