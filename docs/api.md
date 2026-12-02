# The API

Feed has a REST API at `/api/v1` for other programs: the iOS Shortcut, scripts, another client of the journal, whatever you make. The machine-readable description of every route is served by your own instance at `/api/v1/openapi.json`; this page is the short of it.

## Starting from the address

A program needs only the server's address. `GET /api/v1/instance` needs no sign-in and says what is there:

```json
{
  "name": "Feed",
  "version": "1.0.0",
  "api_version": 1,
  "configured": true,
  "stage": "complete",
  "passcode": { "kind": "digits", "length": 6 },
  "supabase_url": "https://abc.supabase.co",
  "anon_key": "…",
  "features": { "meaning": true, "push": true },
  "vapid_public_key": "…",
  "limits": {
    "thought_characters": 20000,
    "ops_per_push": 500,
    "rows_per_pull": 2000,
    "import_bytes": 20000000
  }
}
```

While `configured` is false the server has not been set up, and `stage` says how far it is. The setup routes (`GET /setup/state`, `POST /setup/connect`, `POST /setup/migrate`, `GET /setup/sql`, `POST /setup/passcode`) are what the setup screen itself uses, and are open until setup is finished: a program can take a new server to a journal with them.

## Signing in

There are two ways: with the passcode, as a device of the owner's, or with a token made for one program.

**With the passcode.** `POST /auth/passcode` with `{ "passcode": "…", "device": { "name": "My client", "kind": "client" } }` answers `{ access_token, refresh_token, expires_at, user_id, device_id, supabase_url, anon_key }`. Send the access token as `Authorization: Bearer …`. Before `expires_at` (seconds since 1970), `POST /auth/refresh` with `{ "refresh_token": "…" }` answers a new pair; a refresh token is used once. `POST /auth/signout` with the access token ends the session. The device is listed in Settings with the others, and can be signed out from there. Five wrong passcodes lock sign-in for a while, for everyone.

**With a token.** A program that only reads and writes signs in with a token. Make one in Settings, under "Other programs": it begins `fd_`, is shown once, and can be revoked there, after which it stops at once.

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

| Route                              | What it does                                                                                                                                                                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /thoughts`                   | Writes a thought: `{ body, tz }`, and optionally `written_at`, `lat` and `lng` (together), `id`, `source`. Sending the same `id` again changes nothing, so a retry is safe                                                                     |
| `GET /thoughts`                    | Lists thoughts, newest first: `limit` (100, at most 500), `offset`, and the filters `q`, `tag`, `place_id`, `from`, `to`. With `updated_since`, what changed after that moment and `deleted_ids`, what went                                    |
| `GET /thoughts/:id`                | One thought                                                                                                                                                                                                                                    |
| `PATCH /thoughts/:id`              | Changes `body`, `written_at`, `tz` or `pinned`. The version before is kept                                                                                                                                                                     |
| `DELETE /thoughts/:id`             | Puts it in the trash, where it stays for thirty days                                                                                                                                                                                           |
| `GET /thoughts/:id/revisions`      | Its earlier versions                                                                                                                                                                                                                           |
| `GET /thoughts/:id/related`        | The thoughts nearest to it in meaning, when meaning is on                                                                                                                                                                                      |
| `POST /search/meaning`             | `{ q, k }`: the thoughts nearest in meaning to some words, when meaning is on                                                                                                                                                                  |
| `GET /sketches/:id`                | A sketch's strokes; with `?format=svg`, the drawing                                                                                                                                                                                            |
| `GET /places`, `PATCH /places/:id` | The places, with how many thoughts were written at each; give one your own name                                                                                                                                                                |
| `GET /export`                      | The whole journal as the zip described in [`import-export.md`](import-export.md)                                                                                                                                                               |
| `POST /import`                     | `{ format, text, tz }`, where `format` is `feed`, `markdown`, `csv`, `dayone` or `notes`. Answers `{ added, already, problems }`                                                                                                               |
| `GET /health`                      | Whether the instance is well. Needs no token                                                                                                                                                                                                   |
| `POST /sync/push`                  | `{ ops }`: up to 500 operations, the ones the app itself sends, each with its `op_id`. Answers one result for each: `applied`, `replayed` (it had been sent before, and nothing was done twice) or `refused` with why                          |
| `GET /sync/pull`                   | With `since`, every row that changed after that `seq`, with the new `seq` and `more`. Without, the first sync: thoughts from the newest back, `limit` at a time, with `next` to send as `before_written_at` and `before_id` for the page after |

A thought in an answer has `id`, `body`, `written_at`, `tz`, `local_date` (its day where it was written), `lat`, `lng`, `place_id`, `sketch_id`, `reply_to`, `pinned`, `source`, `revision`, `tags`, `created_at`, `updated_at` and `deleted_at`.

## Keeping a copy in step

A program that keeps its own copy of the journal, to work with no network, does as the app does. It writes to its own copy and to a list of operations waiting to be sent, and sends the list with `POST /sync/push` when it can; sending a batch again is harmless. It reads with `GET /sync/pull`: first with no `since`, page by page until `more` is false, keeping the `seq` of the first page; then with `since` set to the last `seq` it was given. For changes as they happen it may listen to the instance's Supabase Realtime with `supabase_url`, `anon_key` and its access token, as the app does; a program that does not listen pulls now and then.

The API answers a call from any origin that carries an `Authorization` header. It never reads a cookie from another origin.

## An example

```bash
curl -X POST https://feed.example.com/api/v1/thoughts \
  -H "Authorization: Bearer fd_…" -H "Content-Type: application/json" \
  -d '{ "body": "The ferry was late, and nobody minded.", "tz": "Europe/London" }'
```

The iOS Shortcut that does this from Siri is in [`shortcut.md`](shortcut.md).
