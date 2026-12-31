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
  "limits": {
    "thought_characters": 20000,
    "ops_per_push": 100,
    "rows_per_pull": 2000,
    "import_bytes": 20000000
  }
}
```

While `configured` is false the server has not been set up, and `stage` says how far it is. The setup routes (`GET /setup/state`, `POST /setup/connect`, `POST /setup/migrate`, `GET /setup/sql`, `POST /setup/passcode`) are what the setup screen itself uses, and are open until setup is finished: a program can take a new server to a journal with them.

## Signing in

There are two ways: with the passcode, as a device of the owner's, or with a token made for one program.

**With the passcode.** `POST /auth/passcode` with `{ "passcode": "…", "device": { "name": "My client", "kind": "client" } }` answers `{ access_token, refresh_token, expires_at, user_id, device_id, supabase_url, anon_key }`. Send the access token as `Authorization: Bearer …`. Before `expires_at` (seconds since 1970), `POST /auth/refresh` with `{ "refresh_token": "…" }` answers a new pair; a refresh token is used once. `POST /auth/signout` with the access token ends the session. The device is listed in Settings with the others, and can be signed out from there. Five wrong passcodes lock sign-in for a while, for everyone.

**With a token.** A program that only reads and writes signs in with a token. Make one in Settings, under "API tokens": it begins `fd_`, is shown once, and can be stopped there, at once.

```http
Authorization: Bearer fd_…
```

A token acts as you: it can read and write the whole journal. Alone it cannot sign anybody out, change the passcode or the passkeys, or make and stop tokens: those are answered 403, `needs_proof`. With the passcode in the body of that very request it can: `"proof": { "passcode": "…" }` beside whatever the route takes. The passcode is counted with everybody's wrong tries (`wrong_passcode`, 403; `wait`, 429), and kept nowhere. More in [What an iPhone app needs](iphone-app.md#6-what-needs-the-passcode).

## Answers and failures

Answers are JSON. A failure of any route is the same shape, with the matching status:

```json
{ "error": { "code": "bad_request", "message": "A thought needs some text." } }
```

`code` is one of `bad_request` (400), `unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `rate_limited` (429, with `retry_after_seconds`), `needs_proof` and `wrong_passcode` (403), `wait` (429), `upstream_error` (502) and `internal_error` (500). One address may make 600 requests a minute.

## Routes

Every route, under `/api/v1`. "Owner" routes need `Authorization: Bearer` with a session's access token or an API token; the few marked "session" refuse an API token, and those marked "passcode" take one with a `proof`.

### The instance and setting it up

| Route                  | What it does                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `GET /health`          | Whether the instance is well. Needs no sign-in                                                   |
| `GET /instance`        | What the server is (above). Needs no sign-in                                                     |
| `GET /openapi.json`    | The machine-readable description of all of this                                                  |
| `GET /setup/state`     | How far setup is, and which values the server's environment fixes                                |
| `POST /setup/check`    | `{ field, … }`: looks at one field of the connection, and saves nothing. Session after the setup |
| `POST /setup/connect`  | The Supabase address and keys, each checked before it is kept. Session after the setup           |
| `POST /setup/migrate`  | Makes the tables, or brings them up to date                                                      |
| `GET /setup/sql`       | The same as a script to paste into Supabase's SQL editor                                         |
| `POST /setup/passcode` | Chooses the passcode and finishes setup                                                          |

### Signing in and the owner's own

| Route                           | What it does                                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/passcode`           | Signs in (above)                                                                                                    |
| `POST /auth/refresh`            | A new access token and refresh token for a `client`                                                                 |
| `GET /auth/session`             | For the app in a browser: a new access token from its cookie                                                        |
| `POST /auth/signout`            | Ends the session whose access token is sent (or, in a browser, the cookie's). With an API token: stops it. Passcode |
| `POST /auth/signout-everywhere` | Ends every session on every device. Passcode                                                                        |
| `POST /auth/passcode/change`    | `{ current, passcode, confirm }`, the new one of six to twelve digits. Passcode, instead of `current`               |
| `POST /auth/passkey/options`    | What to ask a browser for, to sign in with a passkey of this address                                                |
| `POST /auth/passkey`            | `{ response, device }`, with what the browser gave. Signs in as the passcode does                                   |
| `GET /auth/passkeys`            | The passkeys, of every address. Session                                                                             |
| `POST /auth/passkeys/read`      | The same for an API token, whose proof needs a body. Passcode                                                       |
| `POST /auth/passkeys/options`   | What to ask a browser for, to make one for this address. Session                                                    |
| `POST /auth/passkeys`           | `{ response, name }`, with what the browser gave. Session                                                           |
| `DELETE /auth/passkeys/:id`     | Removes one. Passcode                                                                                               |
| `GET /connection`               | How the server's connection to Supabase is, and its tables. No keys                                                 |
| `POST /connection/test`         | Checks it again, one thing at a time. Changes nothing                                                               |
| `GET /devices`                  | The signed-in devices                                                                                               |
| `DELETE /devices/:id`           | Signs one out. Passcode                                                                                             |
| `GET /tokens`                   | The API tokens                                                                                                      |
| `POST /tokens`                  | Makes one; it is shown this once. Passcode                                                                          |
| `DELETE /tokens/:id`            | Revokes one. Passcode                                                                                               |

### Thoughts

| Route                           | What it does                                                                                                                                                                                                                                                                            |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /thoughts`                | Writes a thought: `{ body, tz }`, and optionally `id`, `written_at`, `lat` and `lng` (together), `accuracy_m`, `place_id` or `where: { name, lat, lng }` (a place, made if new), `pinned` (it leads its day), `source`. Sending the same `id` again changes nothing, so a retry is safe |
| `GET /thoughts`                 | Lists thoughts, newest first: `limit` (100, at most 500), `offset`, and the filters `q`, `tag`, `place_id`, `from`, `to`, `day`, `pinned`, `has=sketch`. `trash=true` lists what was thrown away. With `updated_since`, what changed after that moment and `deleted_ids`, what went     |
| `GET /thoughts/:id`             | One thought                                                                                                                                                                                                                                                                             |
| `PATCH /thoughts/:id`           | Changes `body`, `written_at`, `tz` or `pinned`, which makes it the lead of its day. The version before is kept                                                                                                                                                                          |
| `DELETE /thoughts/:id`          | Throws it away. It can be had back for thirty days. With `?for_good=true`, deletes one already thrown away, for good                                                                                                                                                                    |
| `POST /thoughts/:id/restore`    | Takes it back                                                                                                                                                                                                                                                                           |
| `GET /thoughts/:id/revisions`   | Its earlier versions                                                                                                                                                                                                                                                                    |
| `PUT /thoughts/:id/location`    | Says where a thought with no place was written: `lat` and `lng`, `accuracy_m`, `place_id`                                                                                                                                                                                               |
| `DELETE /thoughts/:id/location` | Forgets where it was written                                                                                                                                                                                                                                                            |
| `GET /sketches/:id`             | A drawing's strokes; with `?format=svg`, the picture                                                                                                                                                                                                                                    |

### Places and settings

| Route                         | What it does                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| `GET /places`                 | The places, with how many thoughts were written at each                            |
| `POST /places`                | Makes a place: `{ name }`, and `lat` and `lng`                                     |
| `PATCH /places/:id`           | Gives one your own name                                                            |
| `DELETE /places/:id/location` | Forgets where a place is, and where each thought there was written. The name stays |
| `GET /settings`               | `theme`, `place`, `place_refine`, `weather`, `lock_after_s`                        |
| `PATCH /settings`             | Changes what is named                                                              |

### Reading

These answer what the app itself works out, by the same code.

| Route                  | What it does                                                                                                                                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /papers/:day`     | A day's paper as the app lays it out: `lead`, `columns` and `brief`, each story with its `headline`, `story`, `place` and time; what the `picture` is of; and the nearest days `before` and `after` with a paper                                                                                       |
| `GET /search`          | `q` in the app's whole query language (words, `"phrases"`, `-not`, `#tags`, `at:`, `in:`, `before:`, `after:`, `hour:`, `has:`, `is:`, `weather:`), `order` (`newest`, `oldest`, `best`), `limit`. Answers `total`, the first `thoughts`, `marks` (where in each the query is answered) and `per_year` |
| `GET /back-page/:year` | `today` (your date; the server does not know your clock). The year as `squares`, a `#` for each day with a thought and a `.` for each without, its three `clues`, and the year `before` it                                                                                                             |

### In and out

| Route          | What it does                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `GET /export`  | The whole journal as the zip described in [`import-export.md`](import-export.md)                                                 |
| `POST /import` | `{ format, text, tz }`, where `format` is `feed`, `markdown`, `csv`, `dayone` or `notes`. Answers `{ added, already, problems }` |

### Keeping in step

| Route             | What it does                                                                                                                                                                                                                                   |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /sync/push` | `{ ops }`: up to 100 operations, the ones the app itself sends, each with its `op_id`. Answers one result for each: `applied`, `replayed` (it had been sent before, and nothing was done twice) or `refused` with why                          |
| `GET /sync/pull`  | With `since`, every row that changed after that `seq`, with the new `seq` and `more`. Without, the first sync: thoughts from the newest back, `limit` at a time, with `next` to send as `before_written_at` and `before_id` for the page after |
| `GET /live`       | Stays open and says when there is something to pull, as it happens: server-sent events, `ready` and `change`, each with the newest `seq`. How to use it: [What an iPhone app needs](iphone-app.md)                                             |

A thought in an answer has `id`, `body`, `written_at`, `tz`, `local_date` (its day where it was written), `lat`, `lng`, `accuracy_m`, `place_id`, `weather`, `sketch_id`, `reply_to`, `prompt_id`, `edit_conflict`, `pinned`, `source`, `revision`, `tags`, `created_at`, `updated_at` and `deleted_at`. Answers may gain fields; ignore what you do not know.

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
