# 09 — Drawings

Thoughts could be drawn before The Edition (spec 23). Nothing is drawn any more, and nothing that was drawn has gone: a thought keeps its drawing, on its paper and on its page, on every device, in the export and through the API.

- A drawing is strokes, not a picture: `fd_sketches.data`, written down compactly (`packages/ink/src/encode.ts`: a version, then for each stroke its tool, ink, size, and its points as differences, with pressure and time). They are drawn as SVG paths by `packages/ink/src/outline.ts`, in the ink of the paper they are on.
- The strokes are not in the pull. They are fetched by id the first time a drawing is looked at on a device that does not have it, and kept: up to 200 MB of fetched strokes, beyond which those fetched longest ago are let go.
- A drawing is read in a worker (`workers/ink.worker.ts`). One of a version this edition does not know, or a damaged one, is left out; the thought is still there.
- A drawing belongs to one thought, and is deleted for good with it.
- An export has each drawing as its strokes and as an SVG file, and an import brings them back (spec 15).

## Acceptance criteria

- [x] A drawing is read back exactly as it was written down, and a damaged one is refused without harm. (`tests/unit/ink.test.ts`)
- [x] A thought from an earlier Feed is on its paper and its page with its drawing. (`tests/e2e/paper.spec.ts`)
- [x] Drawings go out and come back in an archive, and are answered by `GET /sketches/:id` as strokes and as SVG. (`tests/e2e/archive.spec.ts`, `tests/e2e/api.spec.ts`)
- [x] A drawing goes when its thought is deleted for good. (`tests/db/sync.test.ts`)
