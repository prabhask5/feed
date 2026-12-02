# The API

Feed has a small REST API at `/api/v1` for other programs: the iOS Shortcut, scripts, whatever you make. The machine-readable description of every route is served by your own instance at `/api/v1/openapi.json`; this page is the short of it.

## Signing in

A program signs in with a token. Make one in Settings, under "Other programs": it begins `fd_`, is shown once, and can be revoked there, after which it stops at once.

```http
Authorization: Bearer fd_…
```

A token acts as you: it can read and write the whole journal. It cannot make other tokens or subscribe to notifications; those are done in the app.

## Answers and failures

Answers are JSON. A failure of any route is the same shape, with the matching status:

```json
{ "error": { "code": "bad_request", "message": "A thought needs some text." } }
```

`code` is one of `bad_request` (400), `unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `rate_limited` (429, with `retry_after_seconds`), `upstream_error` (502) and `internal_error` (500). One address may make 600 requests a minute.

## Routes

| Route                              | What it does                                                                                                                                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /thoughts`                   | Writes a thought: `{ body, tz }`, and optionally `written_at`, `lat` and `lng` (together), `id`, `source`. Sending the same `id` again changes nothing, so a retry is safe                                  |
| `GET /thoughts`                    | Lists thoughts, newest first: `limit` (100, at most 500), `offset`, and the filters `q`, `tag`, `place_id`, `from`, `to`. With `updated_since`, what changed after that moment and `deleted_ids`, what went |
| `GET /thoughts/:id`                | One thought                                                                                                                                                                                                 |
| `PATCH /thoughts/:id`              | Changes `body`, `written_at`, `tz` or `pinned`. The version before is kept                                                                                                                                  |
| `DELETE /thoughts/:id`             | Puts it in the trash, where it stays for thirty days                                                                                                                                                        |
| `GET /thoughts/:id/revisions`      | Its earlier versions                                                                                                                                                                                        |
| `GET /thoughts/:id/related`        | The thoughts nearest to it in meaning, when meaning is on                                                                                                                                                   |
| `POST /search/meaning`             | `{ q, k }`: the thoughts nearest in meaning to some words, when meaning is on                                                                                                                               |
| `GET /sketches/:id`                | A sketch's strokes; with `?format=svg`, the drawing                                                                                                                                                         |
| `GET /places`, `PATCH /places/:id` | The places, with how many thoughts were written at each; give one your own name                                                                                                                             |
| `GET /export`                      | The whole journal as the zip described in [`import-export.md`](import-export.md)                                                                                                                            |
| `POST /import`                     | `{ format, text, tz }`, where `format` is `feed`, `markdown`, `csv`, `dayone` or `notes`. Answers `{ added, already, problems }`                                                                            |
| `GET /health`                      | Whether the instance is well. Needs no token                                                                                                                                                                |

A thought in an answer has `id`, `body`, `written_at`, `tz`, `local_date` (its day where it was written), `lat`, `lng`, `place_id`, `sketch_id`, `reply_to`, `pinned`, `source`, `revision`, `tags`, `created_at`, `updated_at` and `deleted_at`.

## An example

```bash
curl -X POST https://feed.example.com/api/v1/thoughts \
  -H "Authorization: Bearer fd_…" -H "Content-Type: application/json" \
  -d '{ "body": "The ferry was late, and nobody minded.", "tz": "Europe/London" }'
```

The iOS Shortcut that does this from Siri is in [`shortcut.md`](shortcut.md).
