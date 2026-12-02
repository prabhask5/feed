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

Every route is built. The routes, their request, query and response schemas and who may call each are one list in `packages/shared/src/api.ts`; the OpenAPI document is made from it. A failure of any route is `{ error: { code, message, retry_after_seconds? } }` with the matching status; what the database refuses about a thought itself (an unknown time zone, no text) is a 400 in the caller's words.

| Route                         | What it does                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /thoughts`               | Newest first, `limit` (100, at most 500) and `offset`; `more` says whether to ask again. Filters: `q` (words in the text, as they are), `tag`, `place_id`, `from` and `to` (days, a thought's day being the one where it was written). With `updated_since`: what changed after that moment, oldest change first, and `deleted_ids`, the thoughts thrown away or purged since. Thoughts in the trash are never listed. |
| `POST /thoughts`              | Writes a thought; the same `id` again changes nothing. Without an `id` the server makes a UUIDv7. Coordinates are rounded to five places.                                                                                                                                                                                                                                                                              |
| `GET /thoughts/:id`           | One thought, in the trash or not.                                                                                                                                                                                                                                                                                                                                                                                      |
| `PATCH /thoughts/:id`         | `body`, `written_at`, `tz`, `pinned`, any of them. An edit goes by the rule every device's edit goes by (the operation `thought.edit` on the revision the server has), so the version before is kept.                                                                                                                                                                                                                  |
| `DELETE /thoughts/:id`        | Into the trash, where the purge takes it after thirty days. Again: nothing.                                                                                                                                                                                                                                                                                                                                            |
| `GET /thoughts/:id/revisions` | The earlier versions, oldest first.                                                                                                                                                                                                                                                                                                                                                                                    |
| `GET /sketches/:id`           | The strokes as Feed keeps them; with `?format=svg`, the drawing.                                                                                                                                                                                                                                                                                                                                                       |
| `GET /places`                 | Every place by name, with how many thoughts were written there.                                                                                                                                                                                                                                                                                                                                                        |
| `PATCH /places/:id`           | `name`: the owner's own word for it (`place.rename`).                                                                                                                                                                                                                                                                                                                                                                  |
| `GET /export`                 | The zip of "As built: export and import", made on the server from the database. Six a minute for one address.                                                                                                                                                                                                                                                                                                          |
| `POST /import`                | `{ format, text, tz, date?, sketches? }`: `format` is `feed` (`text` is `thoughts.jsonl`, `sketches` is `sketches.jsonl`), `markdown`, `csv`, `dayone` or `notes`. Read by the same readers as the app's import, written by the same operations, and answered `{ added, already, problems }`. Up to 20 MB. A file from which nothing can be read is a 400.                                                             |

Not built: the filters of spec 11 beyond those above (the query language is the device's own, and runs on the device's index); search by words here is a plain match.

## The printable year

`/almanac/:year/print`: a print stylesheet that lays the year's thoughts out as a book (A5 pages, the year book as front matter, page numbers, the index at the back, sketches as vectors), so the owner can print or save a PDF of a year and keep it on a shelf.

### As built: the printable year

- **Where.** `/almanac/<year>/print`, and "print this year" on a year's book. The page reads the year's thoughts from the device, so it works with no network (the service worker keeps one shell, `/almanac/print`, for every year).
- **The browser does not break the pages; Feed does.** Each block (a day's heading, a thought, an index entry) is laid out once in a page-wide box that is never seen, sixty at a time so that the main thread is not held, and its height read. Pages are packed from the heights: a block that does not fit begins the next page, and a day's heading is never the last thing on one. Each page is a box of exactly 148 × 210 mm that ends with a page break, so the PDF has the pages the screen shows, and the index can say which page a thought is on.
- **The pages.** 1: the year. 2: the year in figures (thoughts, words, days written on, sketches, each month's count, the places and tags written most). Then every thought in the order of time under its day, with its time on the clock where it was written, its place, its words and its sketch as a vector. Then the index: every tag and every place, by the alphabet, with its page numbers. Every page but the first has its number at the foot.
- **A thought longer than about half a page** (1,500 characters) is told in pieces of up to 1,000, cut where a paragraph, a sentence or a word ends, and may run over a page. No other thought is ever split.
- **Black on white**, whatever the theme, in the inks of the day theme: it is for paper. On the screen the pages are shown as sheets with a bar above them (back to the almanac, how many pages, `print, or save as a PDF`), and the bar is not printed.
- **Checked in Chromium:** `page.pdf()` of 140 thoughts has one PDF page for each page box, of 420 × 594.96 pt. Not checked: Safari's and Firefox's own print dialogs, which Playwright cannot drive; the page boxes are the same there, and whether each engine honours `@page { size: A5; margin: 0 }` from its dialog is the owner's to see.

## Acceptance criteria

- [x] Export → import into an empty instance gives an identical archive (round-trip e2e on the seed subset). (`tests/e2e/archive.spec.ts` "an export is one zip of plain files…"; `tests/unit/archive.test.ts`, `tests/unit/zip.test.ts`)
- [x] Each import format with its fixtures; re-importing adds nothing (unit + e2e). (`tests/unit/archive.test.ts`; `tests/unit/local.test.ts` "bringing thoughts in from a file"; `tests/e2e/archive.spec.ts` "each kind of file…")
- [x] Every route is in the OpenAPI document (unit test fails on an undocumented route); envelope and rate limits (e2e). (`tests/unit/api.test.ts`; `tests/e2e/auth.spec.ts` "every failure is the same envelope")
- [x] Export of the 200,000 seed within budget without long tasks (performance test). (`tests/perf/sync.spec.ts`, budget `timing.exportMs`)
- [x] Print layout of a year: page breaks never split a thought, index page numbers are correct (Playwright PDF + text checks). (`tests/e2e/print.spec.ts`: page boxes and overflow in print media in every browser; the PDF's page count and size in Chromium)
