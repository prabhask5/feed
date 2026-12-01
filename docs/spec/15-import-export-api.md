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

## The printable year

`/almanac/:year/print`: a print stylesheet that lays the year's thoughts out as a book (A5 pages, the year book as front matter, page numbers, the index at the back, sketches as vectors), so the owner can print or save a PDF of a year and keep it on a shelf.

## Acceptance criteria

- [ ] Export → import into an empty instance gives an identical archive (round-trip e2e on the seed subset).
- [ ] Each import format with its fixtures; re-importing adds nothing (unit + e2e).
- [x] Every route is in the OpenAPI document (unit test fails on an undocumented route); envelope and rate limits (e2e). (`tests/unit/api.test.ts`; `tests/e2e/auth.spec.ts` "every failure is the same envelope")
- [ ] Export of the 200,000 seed within budget without long tasks (performance test).
- [ ] Print layout of a year: page breaks never split a thought, index page numbers are correct (Playwright PDF + text checks).
