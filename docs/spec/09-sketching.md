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

## Acceptance criteria

- [ ] Encode/decode round-trip is lossless at the quantization (property test); a format version check rejects unknown versions without crashing.
- [ ] Input-to-pixel latency ≤ 1 frame in Chromium and WebKit traces with synthetic pointer streams at 240 Hz (performance test).
- [ ] Drawing a 2,000-point stroke causes no long task over 16 ms (performance trace).
- [ ] Pressure changes width (unit test of the outline); palm rejection after pen use (unit test of the input filter).
- [ ] Undo/redo, eraser (stroke and area), ink and tool changes (e2e).
- [ ] Night theme re-colours sketches by palette mapping (visual baseline).
- [ ] Replay plays at capped pace and can be stopped (e2e).
