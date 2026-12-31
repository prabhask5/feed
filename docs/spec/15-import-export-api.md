# 15 — Import, export and API

The archive belongs to the owner and must outlive this app.

## Export

Under Settings, "Bring in and take out". Made in a worker (`workers/archive.worker.ts`) from the device's own copy, so it needs no signal, and handed over as one `.zip`:

- `thoughts.jsonl`: one thought a line with every field of spec 04 (the place by name, the weather, what it answered, the card it was written under), and `revisions.jsonl`, the earlier versions.
- `thoughts/<year>/<yyyy-mm-dd>.md`: a Markdown file for each day, readable in any editor.
- `sketches.jsonl` and `sketches/<id>.svg`: the drawings, as strokes and as pictures.
- `README.txt`, which describes the format and its version.

Export of the 200,000 seed completes in under a minute on a phone and never blocks the UI.

## Import

On the same page. A file is read on the device, and what is in it is shown (how many, from when to when, the first few, and anything that could not be read) before anything is written. Imported thoughts go through the outbox like any other (idempotent by a stable id derived from source and content, so importing the same file twice adds nothing).

| Format                                   | Notes                                                                                                                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feed export (`.zip` or `thoughts.jsonl`) | Lossless round trip                                                                                                                                                                                                             |
| Markdown / plain text                    | One file per day or one big file; dates from headings or front matter (`# 2019-03-14`, `## 9:41 pm`), configurable pattern; undated lines use the file date, at noon or the moment the file was last changed if that was before |
| CSV                                      | Columns mapped in the preview (date/time, text, optional place, lat, lng)                                                                                                                                                       |
| Day One JSON                             | Text, dates, time zone, location                                                                                                                                                                                                |
| Apple Notes                              | Via a text export (one note → one thought with the note's date)                                                                                                                                                                 |

## API (`/api/v1`)

Thin REST over the same tables and RPCs, with the caller's bearer token (the owner's session or an API token), one envelope for errors (`{ error: { code, message } }`), rate limits, and an OpenAPI document at `/api/v1/openapi.json` built from the zod schemas.

Every route is built. The routes, their request, query and response schemas and who may call each are one list in `packages/shared/src/api.ts`; the OpenAPI document is made from it. A failure of any route is `{ error: { code, message, retry_after_seconds? } }` with the matching status; what the database refuses about a thought itself (an unknown time zone, no text) is a 400 in the caller's words.

| Route                         | What it does                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /thoughts`               | Newest first, `limit` (100, at most 500) and `offset`; `more` says whether to ask again. Filters: `q` (words in the text, as they are), `tag`, `place_id`, `from` and `to` (days, a thought's day being the one where it was written). With `updated_since`: what changed after that moment, oldest change first, and `deleted_ids`, the thoughts thrown away or purged since. Thoughts in the trash are never listed. |
| `POST /thoughts`              | Writes a thought; the same `id` again changes nothing. Without an `id` the server makes a UUIDv7. Coordinates are rounded to five places.                                                                                                                                                                                                                                                                              |
| `GET /thoughts/:id`           | One thought, in the trash or not.                                                                                                                                                                                                                                                                                                                                                                                      |
| `PATCH /thoughts/:id`         | `body`, `written_at`, `tz`, `pinned` (the lead of its day), any of them. An edit goes by the rule every device's edit goes by (the operation `thought.edit` on the revision the server has), so the version before is kept.                                                                                                                                                                                            |
| `DELETE /thoughts/:id`        | Into the trash, where the purge takes it after thirty days. Again: nothing.                                                                                                                                                                                                                                                                                                                                            |
| `GET /thoughts/:id/revisions` | The earlier versions, oldest first.                                                                                                                                                                                                                                                                                                                                                                                    |
| `GET /sketches/:id`           | The strokes as Feed keeps them; with `?format=svg`, the drawing.                                                                                                                                                                                                                                                                                                                                                       |
| `GET /places`                 | Every place by name, with how many thoughts were written there.                                                                                                                                                                                                                                                                                                                                                        |
| `PATCH /places/:id`           | `name`: the owner's own word for it (`place.rename`).                                                                                                                                                                                                                                                                                                                                                                  |
| `GET /export`                 | The zip described above, made on the server from the database. Six a minute for one address.                                                                                                                                                                                                                                                                                                                           |
| `POST /import`                | `{ format, text, tz, date?, sketches? }`: `format` is `feed` (`text` is `thoughts.jsonl`, `sketches` is `sketches.jsonl`), `markdown`, `csv`, `dayone` or `notes`. Read by the same readers as the app's import, written by the same operations, and answered `{ added, already, problems }`. Up to 20 MB. A file from which nothing can be read is a 400.                                                             |

`GET /thoughts?q=` is a plain match of words. The whole query language of spec 11 is `GET /search`, answered by the device's own index code on the server (spec 22).

## Acceptance criteria

- [x] Export → import into an empty instance gives an identical archive (round-trip e2e on the seed subset). (`tests/e2e/archive.spec.ts` "an export is one zip of plain files…"; `tests/unit/archive.test.ts`, `tests/unit/zip.test.ts`)
- [x] Each import format with its fixtures; re-importing adds nothing (unit + e2e). (`tests/unit/archive.test.ts`; `tests/unit/local.test.ts` "bringing thoughts in from a file"; `tests/e2e/archive.spec.ts` "each kind of file…")
- [x] Every route is in the OpenAPI document (unit test fails on an undocumented route); envelope and rate limits (e2e). (`tests/unit/api.test.ts`; `tests/e2e/auth.spec.ts` "every failure is the same envelope")
- [x] Every route answers with the status and the shape it is described with, and refuses in the same words. (`tests/e2e/described.spec.ts`)
- [x] Export of the 200,000 seed within budget without long tasks (performance test). (`tests/perf/sync.spec.ts`, budget `timing.exportMs`)
