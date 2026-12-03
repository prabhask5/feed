# 09 — Sketching

A quick doodle is a thought too. Sketching must feel like a good pencil on good paper: zero perceptible lag, pressure that responds, and lines that look drawn, not plotted.

## Canvas

- The composer's scrap becomes a drawing surface (aspect ratio chosen by the owner: square, landscape, portrait; default square). Text and sketch can coexist on one thought (the text sits under the drawing).
- Input: Pointer Events with coalesced and predicted events; `touch-action: none` on the canvas; Apple Pencil pressure and tilt when present; finger draws with simulated pressure from velocity. Palm rejection: when a pen has been seen in the session, touch does not draw (two fingers still pan/zoom).
- Rendering: the live stroke is drawn on a dedicated canvas each frame from the stroke model (perfect-freehand-style outline from points and pressure); finished strokes are committed to a second, static canvas. Latency from input event to pixels ≤ 1 frame. Pinch to zoom up to 4×.
- **Tools**, drawn as objects in a little pencil case: graphite pencil (grain texture via a baked mask), ink pen (crisp, pressure-thinned), marker (flat, slightly translucent), eraser (stroke erase and area erase). Five inks per direction (e.g. graphite, black, ink blue, red pencil, ochre), each with a night value. Undo/redo (two-finger tap / three-finger tap, and buttons).
- A grid or dot guide matching the paper stock, toggleable.

## Model and storage

- A sketch is an ordered list of strokes; a stroke is `{tool, ink, size, points: [x, y, pressure, t]}` in a 0–1000 coordinate space of the sketch's aspect ratio.
- **Encoding**: points are quantized (x, y to 0.1 unit, pressure to 1/255, t delta in ms), delta-encoded, varint-packed and base64'd into `fd_sketches.data` (`text`), with a version byte. A typical doodle is ≤ 10 KB. Encoding and decoding run in a worker.
- Rendering a stored sketch produces SVG path outlines (memoized per sketch, theme and size); the feed shows the SVG, never a live canvas.
- **Replay**: the thought view can replay the sketch at its real pace (capped at 8 s total, sped up proportionally), a lovely way to watch your past self draw.
- Sketches can be exported as SVG and PNG (spec 15).

### As built: the engine's core

- **The sheet** is 1000 units along its longer side: square 1000 × 1000, landscape 1000 × 750, portrait 750 × 1000. A point is quantized as it is drawn (a tenth of a unit, 1/255 of pressure, a whole millisecond since the sketch was begun), so what is on the pad is exactly what is kept.
- **The encoding** (`packages/ink/src/encode.ts`): the character `1`, then base64 of variable-length integers: the sheet's shape, the number of strokes, and for each stroke its tool, ink, size in tenths and its points, each as the difference from the one before (zigzag for the signed ones). A sketch that begins with another character is refused by name (`UnknownSketchVersion`); one that is cut short or changed is refused (`BadSketch`), and a count that claims more strokes or points than there are bytes is not believed.
- **Outlines** come from `perfect-freehand`, with a look per tool (`TOOL_LOOK`): the pencil answers pressure most and tapers, the pen less, the marker not at all and is a little see-through. The same outline is what the feed draws as SVG and what the pad will fill on its canvas.
- **Storage and sync.** A drawing is an operation of its own, `sketch.create`, queued before the thought that points at it and in the same transaction. The pull carries a sketch's id and shape, not its strokes; a device that did not draw it fetches the strokes from the server the first time the sketch is looked at and keeps them. Reading (decoding and outlining) is done in a worker (`apps/web/workers/ink.worker.ts`). A sketch goes when its thought is deleted for good. The cap on how much is kept (200 MB, spec 06) is not built yet.
- **In the feed** a sketch is drawn in the box the feed already keeps for one (176 px tall), its width following the sheet's shape, so a sketch arriving moves nothing. The inks are tokens (`--sketch-0` to `--sketch-4`) with night values, so a sketch is re-coloured by the palette, not inverted.

### As built: the pad

- **Where it is.** A `sketch` chip beside the Stamp opens the pad under the composer (`apps/web/components/journal/sketch-pad.tsx`, fetched when first opened, so none of it is on the way to the cursor). The Stamp then keeps the drawing with whatever words there are, or with none: a drawing alone is a thought. The sheet's shape is chosen before the first stroke and is settled by it.
- **Two canvases.** A finished stroke is filled once on the lower one; the stroke in hand is drawn again on the upper one at each frame, from every place the pointer has been (coalesced events) and the places the browser expects it to be next (predicted events, which are drawn and never kept). The canvases have as many pixels as the sheet has on the screen, up to three to a point.
- **Pressure and palms** (`packages/ink/src/input.ts`). A pen that reports pressure is believed. Anything else presses by its speed: firm when slow, light when fast. Once a pen has drawn, a finger no longer draws for as long as the pad is open.
- **Two fingers** move the sheet and enlarge it up to four times; back at its own size it returns to its place. A tap of two fingers (down and up within 350 ms, none having travelled 12 px from where it came down) takes a step back; of three, a step forward. A finger's stroke is given up when a second finger comes down.
- **The pencil case** is the design's: pencil, pen, marker and eraser as doodles, the five inks as scribbles, and arrows for undo and redo. The eraser rubs out what is under it, leaving the rest of a stroke as strokes of their own, or, with `erase whole strokes` on, takes every stroke it touches (`packages/ink/src/erase.ts`). One pass of the eraser is one step of the history, which keeps the last 200.
- **The guide** is a grid of dots on the paper, not in the sketch.
- **Writing down** is done in the worker (`workers/ink.worker.ts`) when the thought is stamped.
- **Replay** (`packages/ink/src/replay.ts`). The thought's sheet offers `watch it drawn`: the strokes appear at the pace they were drawn, pauses and all, or, when the drawing took more than eight seconds, that many times faster so that it takes eight. It can be stopped, and is not offered when the owner has asked for less motion.
- **Saved as a picture.** A thought's sheet has `png` and `svg` beside `watch it drawn`: the drawing as the same SVG the export writes (`sketchSvg`), or that SVG drawn into a PNG three times the size of its sheet. Made on the device, from the strokes it already has (`lib/client/save-sketch.ts`, fetched when asked for). The API gives the SVG too (`GET /sketches/:id?format=svg`). Not checked on a real iPhone: what an installed app does with a file it is handed to save.
- **The pencil's grain.** A stroke of the pencil is marked as graphite in the drawing (`grain`), and wherever a sketch is shown its graphite is laid under the baked grain mask (`/art/mask/grain.webp`, tiled as an SVG pattern in a mask): the paper shows through it in specks. A mask, not a filter; it is rastered with the drawing. The pad shows the stroke plain while it is being drawn, and the saved SVG and PNG are plain too.
- **The pen's lean.** A pen held low draws broader: from twenty degrees off upright to seventy the pressure it reports counts for up to half as much again (`pressureOf`, `tiltOf`). The lean is folded into the pressure that is kept, so the format of a sketch is unchanged and a sketch drawn again is the same. Not checked with a real Pencil.

## Acceptance criteria

- [x] Encode/decode round-trip is lossless at the quantization (property test); a format version check rejects unknown versions without crashing. (`tests/unit/ink.test.ts` "a sketch written down": 300 invented sketches, the edges of what a point can be, another version, and 1,200 damaged ones)
- [x] Input-to-pixel latency ≤ 1 frame in Chromium and WebKit traces with synthetic pointer streams at 240 Hz (performance test). (`tests/perf/sketch.spec.ts` in Chromium, and `tests/e2e/sketch.spec.ts` "the stroke in hand is on screen within a frame of the pointer moving" in Chromium, WebKit and Firefox: four places a frame, and at the next frame the stroke is where the pointer was)
- [x] Drawing a 2,000-point stroke causes no long task over 16 ms (performance trace). (`tests/perf/sketch.spec.ts`: the handlers of a frame's four moves, the drawing of the stroke in hand, and finishing it are each timed; the longest is about 2 ms)
- [x] Pressure changes width (unit test of the outline); palm rejection after pen use (unit test of the input filter). (`tests/unit/ink.test.ts` "the shape of a stroke", "what the pad makes of a pointer")
- [x] Undo/redo, eraser (stroke and area), ink and tool changes (e2e). (`tests/e2e/sketch.spec.ts` "tools and inks, undo and redo, and both erasers", "the sheet's shape, a finger and a pen, and taps of two and three fingers"; `tests/unit/ink.test.ts` "undo, redo and the eraser")
- [x] Night theme re-colours sketches by palette mapping (visual baseline). (baselines `drawing-night-*` and `pad-night-*`; `tests/e2e/sketch.spec.ts` "by night the same sketch is in the night's inks")
- [x] Replay plays at capped pace and can be stopped (e2e). (`tests/e2e/sketch.spec.ts` "a sketch can be watched being drawn again…", "with reduced motion…"; `tests/unit/ink.test.ts` "watching a sketch being drawn again")
