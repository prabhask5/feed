# What an iPhone app needs

The server's address and an API token, and nothing else. Everything below is under `https://<your Feed>/api/v1`; the machine-readable description is at `/api/v1/openapi.json`. Supabase is never talked to directly, so a gate in front of Feed needs to leave out only `/api` (and `/demo`, if you want it).

## 1. Connect

1. `GET /instance` needs no token. It says that this is a Feed (`"name": "Feed"`), and whether it is set up (`configured`). Anything else than JSON means that something in front of Feed covers `/api`.
2. The token is made in Settings, under _API tokens_, where it is shown once beside the address, each with a key that copies it. Send it with everything: `Authorization: Bearer fd_…`. It does not run out, and is stopped in the same place. Keep it in the Keychain.
3. `GET /settings` tells whether it is good: `200`, or `401` when it is not known or was stopped.

## 2. Fill the phone's store

`GET /sync/pull` with no `since` is the first sync: thoughts from the newest back, so that today is there from the first page. Rows come as they are: `thoughts`, `places` and `settings`, by `id`. A thought with a `deleted_at` is in the trash, and what is in `tombstones` is gone for good. No `settings` means that none was ever changed: `GET /settings` says what holds then. `prompts` and `sketches` are from earlier Feeds. While `more` is true, ask again with `before_written_at` and `before_id` from `next`. **Keep the `seq` of the first page**: it is where keeping up begins.

## 3. Hear of changes in real time

`GET /live` stays open and answers with [server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html):

```
event: ready
data: {"seq":1204}

event: change
data: {"seq":1207}

: beat
```

- `ready` comes at once. From then on, whatever changes is told of, usually within half a second.
- On `ready` and on every `change`: if its `seq` is higher than yours, `GET /sync/pull?since=<yours>` and keep the `seq` it answers, until `more` is false. An event never says what changed.
- A line that begins with `:` says only that the connection lives. It comes every 20 seconds: after 45 seconds of nothing at all, take the connection for dead.
- When it ends, connect again after 1 second, then 2, 4 and so on up to 30. `ready` tells you whether you missed something.
- If it cannot be had, pull every 2 seconds while the app is open. As a safety net, pull every 30 seconds in any case.
- Hang up when the app has been in the background for 30 seconds; connect when it is back, and `ready` says what was missed.
- A stream whose token is stopped ends at once. Connecting again then answers `401`: ask for a new token, and keep what is on the phone.

`URLSession.bytes(for:)` reads it line by line. Give the request a `timeoutInterval` of 45 seconds: it counts from the last byte.

## 4. Write, also with no signal

Put a change in the phone's own store and in a queue, show it, and send the queue in order: `POST /sync/push` with `{ "ops": [...] }`, a hundred at most. Each has an `op_id` made on the phone, so sending one again does nothing. Each is answered for: `applied`, `replayed`, or `refused` with why. What the phone wrote itself comes back as a `change` like any other, and pulling it changes nothing.

| `kind`             | What goes with it                                                                                                                              |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `thought.create`   | `thought`: `id`, `body`, `written_at`, `tz`; and `lat`, `lng`, `place_id`, `pinned`                                                            |
| `thought.edit`     | `id`, `base_revision`, and `changes` with only what is new                                                                                     |
| `thought.pin`      | `id`, `pinned`: it leads its day, or no longer does                                                                                            |
| `thought.delete`   | `id`: into the trash, for thirty days                                                                                                          |
| `thought.restore`  | `id`: out of it again                                                                                                                          |
| `thought.purge`    | `id`: gone for good                                                                                                                            |
| `thought.locate`   | `id`, `lat`, `lng`, `accuracy_m`, `place_id`: found a moment after it was printed. Only for a thought that has neither coordinates nor a place |
| `thought.unlocate` | `id`: its coordinates are forgotten                                                                                                            |
| `place.create`     | `place`: `id`, `name`, `lat`, `lng`, `source: "device"`; before its first thought                                                              |
| `place.rename`     | `id`, `name`                                                                                                                                   |
| `place.clear`      | `id`: where it is is forgotten                                                                                                                 |
| `settings.set`     | `changes` with only what is new                                                                                                                |

Ids are made on the phone, as UUIDv7. `/openapi.json` has every field.

```json
{
  "ops": [
    {
      "op_id": "01941f29-7c00-7000-8000-000000000001",
      "kind": "thought.create",
      "thought": {
        "id": "01941f29-7c00-7000-8000-000000000002",
        "body": "The kettle sounds like rain.",
        "written_at": "2026-12-28T17:20:00.000Z",
        "tz": "America/New_York"
      }
    }
  ]
}
```

A push that is refused as a whole with `400` or `403` is final. Anything else, or no answer, is worth another try: at once when there is signal again or the app is opened, else after 1 second, then 2, 4 and so on up to 30.

A thought that comes back with `edit_conflict: true` was changed on two devices. Both versions are kept: `GET /thoughts/:id/revisions` has the others.

## 5. When something goes wrong

Every failure is `{"error": {"code": "…", "message": "…"}}`: a word to act on, and a sentence that can be shown as it is. `429` and `503` come with `Retry-After`, in seconds: ask again no sooner.

| Code                            | Status | What to do                                                       |
| ------------------------------- | ------ | ---------------------------------------------------------------- |
| `unauthorized`                  | 401    | The token is not known or was stopped: ask for another           |
| `forbidden`                     | 403    | That is a browser's alone                                        |
| `needs_proof`, `wrong_passcode` | 403    | Part 6                                                           |
| `wait`                          | 429    | Part 6                                                           |
| `not_found`                     | 404    | It is not there (any longer)                                     |
| `rate_limited`                  | 429    | Wait as long as `Retry-After` says                               |
| `upstream_error`                | 502    | Supabase did not answer: try again later, as with no answer      |
| `not_configured`                | 503    | Feed has not been set up yet: `GET /instance` says how far it is |

## 6. What needs the passcode

Who may come in is not for a token alone: a program that found one must get no further with it. An app does these too, with the web app's passcode in the body of the very request:

```json
{ "name": "Watch", "proof": { "passcode": "123456" } }
```

| Request                                                  |                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `POST /tokens`, `DELETE /tokens/{id}`                    | Makes a token, stops one. `GET /tokens` needs no passcode, and marks the app's own with `current: true` |
| `DELETE /devices/{id}`                                   | Signs a device out                                                                                      |
| `POST /auth/passkeys/read`, `DELETE /auth/passkeys/{id}` | The passkeys. A new one is made in the web app, because it belongs to its address                       |
| `POST /auth/passcode/change`                             | `passcode` and `confirm`. Nobody is signed out by it, and every token goes on working                   |
| `POST /auth/signout`                                     | Signs the app out: its token is stopped                                                                 |
| `POST /auth/signout-everywhere`                          | Ends every session. Tokens go on working                                                                |

- **Ask for it each time, and keep it nowhere.** `passcode.length` of `/instance` says how many digits to draw; the last one sends it. `kind: "phrase"` is a passcode from before there were digits only: a field and a button.
- `403 needs_proof`: none was sent. `403 wrong_passcode`: _Not that one._ `429 wait`: too many wrong ones, everybody's together; `Retry-After` counts down, and `error.wrong` says whether this one was looked at. **None of them is a `401`**: that still means that the token was stopped.
- Send it once. After no answer look what is there before you ask again, or there are two tokens.
- After signing out, keep the token until there is a `200`, or a `401` to the next request. A failure or no answer says nothing: a token that was not stopped goes on working.
- A server from before this has no `proof` in `/instance` and refuses all of it.

## 7. The rest

A token reads and writes the whole journal, its places, settings, export and import. What it can't do, with the passcode neither: make a passkey, have a browser's session, and connect another Supabase (`POST /setup/connect`, `/setup/check`). Those answer `403 forbidden`. It may bring the tables up to date: `POST /setup/migrate`.
