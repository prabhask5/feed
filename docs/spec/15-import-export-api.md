# 15 — Import, export and API

The archive belongs to the owner and must outlive this app.

## Export

From Settings, generated in a worker and downloaded as one `.zip`:

- `thoughts.jsonl`: one thought per line with every field of spec 04 (place name inlined, weather, reply and prompt references), plus `revisions.jsonl`.
- `thoughts/<year>/<yyyy-mm-dd>.md`: one Markdown file per day, readable in any editor (time, place, text, sketch as an image link).
- `sketches/<id>.svg` and `.png`.
- `README.txt` describing the format and its version.

Export of the 200,000 seed completes in under a minute on a phone and never blocks the UI.

## Import

From Settings, a file picker; preview of what will be imported (count, date range, a sample) before anything is written; imported thoughts go through the outbox like any other (idempotent by a stable id derived from source and content, so importing the same file twice adds nothing).

| Format                                   | Notes                                                                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feed export (`.zip` or `thoughts.jsonl`) | Lossless round trip                                                                                                                                         |
| Markdown / plain text                    | One file per day or one big file; dates from headings or front matter (`# 2019-03-14`, `## 9:41 pm`), configurable pattern; undated lines use the file date |
| CSV                                      | Columns mapped in the preview (date/time, text, optional place, lat, lng)                                                                                   |
| Day One JSON                             | Text, dates, time zone, location                                                                                                                            |
| Apple Notes                              | Via a text export (one note → one thought with the note's date)                                                                                             |

## API (`/api/v1`)

Thin REST over the same tables and RPCs, with the caller's bearer token (the owner's session or an API token), Stellar's envelope (`{ error: { code, message } }`), rate limits, and an OpenAPI document at `/api/v1/openapi.json` built from the zod schemas.

Built so far: `POST /thoughts`, `GET /thoughts/:id`, the auth, device, token and setup routes, `GET /health` and `GET /openapi.json`. The routes, their request and response schemas and who may call each are one list in `packages/shared/src/api.ts`; the OpenAPI document is made from it. A failure of any route is `{ error: { code, message, retry_after_seconds? } }` with the matching status; what the database refuses about a thought itself (an unknown time zone, no text) is a 400 in the caller's words. `POST /thoughts` without an `id` is given a UUIDv7 by the server; coordinates are rounded to five places.

`GET/POST /thoughts` (list with `updated_since` + `deleted_ids` delta, filters as in spec 11; create idempotent by `id`), `GET/PATCH/DELETE /thoughts/:id`, `GET /thoughts/:id/revisions`, `GET /sketches/:id`, `GET /places`, `PATCH /places/:id`, `POST /import`, `GET /export`, `GET /health`, auth endpoints (spec 05).

## As built: export and import

- **Where.** Settings, "Your archive": `export everything` and `bring in a file`. Both are done in a worker (`workers/archive.worker.ts`) from the device's own store, so an export works with no network.
- **The zip** is written by Feed itself (`packages/shared/src/archive/zip.ts`), its files stored and not compressed: any tool opens it, and the device does no compression work. It holds more than 65,535 files when it must (the newer count is written beside the old one). It is made in memory and handed over as one file to save.
- **What is in it.** `README.txt`, `thoughts.jsonl`, `revisions.jsonl`, `sketches.jsonl` (each sketch's strokes as Feed keeps them, which is what an import draws it from again), `sketches/<id>.svg`, and `thoughts/<year>/<yyyy-mm-dd>.md`. Thoughts are in the order of the pages they are on (their day where they were written, then their moment). Thoughts in the trash are left out.
- **No `.png` of a sketch.** The SVG is the drawing itself, on its paper and in its inks by day, and opens in every browser and drawing program; a raster copy would be the larger part of the archive and would say nothing more. Owner's call if one is wanted.
- **Sketches and earlier versions the device does not have** (a device fetches a sketch's strokes when it is first looked at, and a thought's versions when they are asked for) are fetched from the owner's Supabase during the export when there is a network. With none, the export has what the device has, and its README says how many sketches are missing.
- **Reading a file.** A `.zip` is read as its files. `thoughts.jsonl` (in a zip or alone) is Feed's own; a `.csv` is CSV; a `.json` is Day One's; `.md`, `.markdown` and `.txt` are Markdown or plain text, or, when the owner ticks "each file is one thought", notes. Several text files may be chosen at once.
- **Markdown and text.** A heading that is a date (`# 2019-03-14`) begins a day; a heading that is a time (`## 9:41 pm`, `## 21:41`, `## 9pm`) begins a thought at that time; each paragraph is a thought. Paragraphs under one time are a minute apart; paragraphs with no time are given noon and the minutes after. The day of a file with no date heading is its front matter's `date:`, or a date in its name, or the day it was last changed. Times are wall times in the device's time zone. The pattern is fixed; a configurable one is not built.
- **CSV.** The header names the columns; date and text are guessed from the usual names and shown in the preview, where each can be set to another column. A date with no zone is a wall time in the device's zone; with no time, noon.
- **Notes.** One file, one thought: on the date in the file's name at noon, or else at the moment the file was last changed.
- **The preview** says how many thoughts, from which day to which, the first three, and what could not be read (a row with no date, a line that is not JSON). Nothing is written until `bring them in`. A thought longer than 20,000 characters is said and left out, since the journal would refuse it.
- **Ids.** A thought from a Feed export keeps its id. Any other is given one made from its format, its moment and its words (SHA-256, shaped as a UUID of version 8), so the same thought from the same kind of file is the same thought every time. A thought the device already has, in the trash or not, is left as it is.
- **Through the outbox**, five hundred at a time (`bringIn` of `packages/local`): a place by its name (found, or made with the file's coordinates), then the sketch and the owner's own card that a thought points at, then the thought. A thought that answers another is sent after it. `source` is `import:<format>`, or what a Feed export says it was.
- **What a round trip keeps:** every thought's id, words, moment, time zone, coordinates, place by name, the thought it answers, the card it was written under, its sketch, whether it is pinned, and its source. **What it does not:** earlier versions (they are in the export to read, and are not brought in), the weather (the server fills it in again when that is switched on), place ids, and the times of creation and last change.

## The printable year

`/almanac/:year/print`: a print stylesheet that lays the year's thoughts out as a book (A5 pages, the year book as front matter, page numbers, the index at the back, sketches as vectors), so the owner can print or save a PDF of a year and keep it on a shelf.

## Acceptance criteria

- [x] Export → import into an empty instance gives an identical archive (round-trip e2e on the seed subset). (`tests/e2e/archive.spec.ts` "an export is one zip of plain files…"; `tests/unit/archive.test.ts`, `tests/unit/zip.test.ts`)
- [x] Each import format with its fixtures; re-importing adds nothing (unit + e2e). (`tests/unit/archive.test.ts`; `tests/unit/local.test.ts` "bringing thoughts in from a file"; `tests/e2e/archive.spec.ts` "each kind of file…")
- [x] Every route is in the OpenAPI document (unit test fails on an undocumented route); envelope and rate limits (e2e). (`tests/unit/api.test.ts`; `tests/e2e/auth.spec.ts` "every failure is the same envelope")
- [x] Export of the 200,000 seed within budget without long tasks (performance test). (`tests/perf/sync.spec.ts`, budget `timing.exportMs`)
- [ ] Print layout of a year: page breaks never split a thought, index page numbers are correct (Playwright PDF + text checks).
