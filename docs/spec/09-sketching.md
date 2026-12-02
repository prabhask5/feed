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

## Acceptance criteria

- [x] Encode/decode round-trip is lossless at the quantization (property test); a format version check rejects unknown versions without crashing. (`tests/unit/ink.test.ts` "a sketch written down": 300 invented sketches, the edges of what a point can be, another version, and 1,200 damaged ones)
- [ ] Input-to-pixel latency ≤ 1 frame in Chromium and WebKit traces with synthetic pointer streams at 240 Hz (performance test).
- [ ] Drawing a 2,000-point stroke causes no long task over 16 ms (performance trace).
- [ ] Pressure changes width (unit test of the outline); palm rejection after pen use (unit test of the input filter).
- [ ] Undo/redo, eraser (stroke and area), ink and tool changes (e2e).
- [ ] Night theme re-colours sketches by palette mapping (visual baseline).
- [ ] Replay plays at capped pace and can be stopped (e2e).
