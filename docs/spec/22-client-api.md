# 22 — The API, whole

Everything the app does can be done through `/api/v1` by another client that has been given nothing but the server's address. The web app is one client of the journal; this is the contract for any other. It has a public description of the instance, setup through the API, a passcode sign-in that hands a client its tokens, and resources that can be kept in step.

## The promise

- **One address is enough.** A client asks `GET /api/v1/instance` and learns what the server is, whether it has been set up, how its passcode is entered, and what it can do. Nothing else has to be typed.
- **Parity.** Each thing a person can do in the app has a route, and a test that does it through the API alone. The list is at the end of this section, feature by feature, and a feature added to the app is added to it.
- **The same rules.** A write through the API is the same operation a device sends (`fd_apply_ops`): an edit keeps the version before it, a delete is the trash, the server applies an operation once.
- **Nothing new leaves the server.** The API adds no third party, and thought text goes only to the caller.

## Finding and setting up an instance

- `GET /api/v1/instance` (public, any origin): `{ name, version, api_version, configured, stage, passcode: { kind, length }, supabase_url, anon_key, limits }`. The Supabase fields are null until the instance is set up; they are public values, and are what a client that wants live changes subscribes with.
- Setup is the wizard's own endpoints (spec 18), open until setup is finished and the owner's afterwards: `GET /setup/state`, `POST /setup/connect` (the Supabase URL and keys, checked one by one), `POST /setup/migrate`, `GET /setup/sql`, `POST /setup/passcode`. A client can take a fresh server from nothing to a journal with these.

## Signing in

- `POST /auth/passcode` with `{ passcode, device: { name, kind } }`. A browser (`web`, `pwa`) is given its session in an httpOnly cookie, as now. Any other kind (`client`) is given `{ access_token, refresh_token, expires_at, user_id, device_id }` in the answer, and keeps them itself.
- `POST /auth/refresh` with `{ refresh_token }`: a new pair. A refresh token is used once.
- `Authorization: Bearer <access_token>` on every other call. `POST /auth/signout` ends that session; devices are listed and revoked as in spec 05; five wrong passcodes lock sign-in for everyone, as in spec 05.
- API tokens (spec 15) remain, for programs that only write and read. A session can do everything; a token alone cannot sign anybody in or out, change the passcode or the passkeys, or make and stop tokens. With the passcode beside it, in the body of each such request, it can do all of these but sign in and make a passkey (spec 05); `proof` in `/instance` says so.

## Keeping in step

A client that works with no network keeps its own copy and an outbox, as the app does (spec 06), and has two routes for it:

- `POST /sync/push` with `{ ops: [...] }`: up to a hundred of the operations of spec 06 (the database's own limit for one call), each with its `op_id`. Answered one for one: `applied`, `replayed`, or `refused` with why. Sending a batch again changes nothing.
- `GET /sync/pull?since=<seq>&limit=`: every row of every kind that changed after `seq`, in order, with the next `seq` and whether there is more. With no `since`, the first sync: thoughts from the newest back, a page at a time, by the cursor the answer gives.
- `GET /live`: real time, with nothing but Feed's own address and any token it takes. It stays open and says that there is something to pull, and up to which `seq`: `ready` at once, `change` each time after that. Never what changed: there is one way in for data. From `ready` on nothing is missed.
  - However many listen, the server listens to Supabase once, from the first until half a minute after the last. What Realtime says is a hint: the newest `seq` is looked at then, and every three seconds besides, which finds what it dropped.
  - Changes within 50 ms are told together, and nothing is told when nothing changed.
  - A comment every 20 seconds keeps the connection from being cut by a proxy, and it must not be packed on the way (`no-transform`), or it would be held back.
  - It ends within a minute when its token is stopped, and at once when the server stops. Twenty may listen.
- A client that has a session can listen to the instance's Supabase Realtime itself, with the `supabase_url` and `anon_key` of `/instance`, as the app does. One that does not listen pulls.

A client that never works offline needs neither: the resources below are enough.

## Resources

All lists answer `{ <name>: [...], more }` with `limit` and `offset`, or as said. All writes are idempotent by the `id` the client sends.

- **Thoughts**: as spec 15, and: a thought is written with its place (`place_id`, or `where: { name, lat, lng }`, a place made if new), and with `pinned` to make it the lead of its day; the answer carries `weather`, `accuracy_m` and `edit_conflict` too. `GET /thoughts` also takes `pinned`, `has=sketch`, `trash` and `day`. `POST /thoughts/:id/restore`; `DELETE /thoughts/:id?for_good=true` (of one already thrown away); `PUT` and `DELETE /thoughts/:id/location`.
- **A day's paper**: `GET /papers/:day`: the thoughts of a day laid out as the app lays them out (which leads, the columns, those in brief), with the words of each cut into headline and story, the moon, and the days before and after that have a paper.
- **The back page**: `GET /back-page/:year?today=`: the squares of the year and its clues. The date is the client's own: the server does not know its clock.
- **Search**: `GET /search?q=` in the whole query language of spec 11, answered by the index the app uses, with `order`, `limit`, where in each thought the query is answered, and the count for each year.
- **Drawings**: `GET /sketches/:id`, as strokes or as SVG (spec 09).
- **Places**: `GET /places`, `POST /places`, `PATCH /places/:id`, `DELETE /places/:id/location`.
- **Settings**: `GET` and `PATCH /settings`: every setting of the journal.
- **Archive**: `GET /export`, `POST /import`.
- **The owner**: `POST /auth/passcode/change`, `/auth/passkeys`, `GET /devices`, `DELETE /devices/:id`, `POST /auth/signout-everywhere`, `GET/POST/DELETE /tokens`.

## How the server reads

Search, a day's paper and a year's back page are answered from the journal as the server holds it in memory for the API (`lib/server/reading.ts`), by the same shared code the device runs: filled by the same first sync a device makes, and brought up to date by `seq` before every answer. It is read as the caller, so row level security applies; it is let go after ten minutes without a question. The app never asks these routes: its own copy is on the device. A journal of 200,000 thoughts is tens of megabytes there while it is held; an instance whose API is never asked holds nothing.

## Conventions

As spec 15: `/api/v1`; JSON; a failure is `{ error: { code, message, retry_after_seconds? } }`; limits by address; `GET /api/v1/openapi.json` is made from the same schemas the routes check, and a test fails on a route that is not in it. Answers may gain fields; a client ignores what it does not know. Cross-origin calls with a bearer token are allowed from any origin; a cookie is only ever read from the app's own.

## Acceptance criteria

- [x] A client given only the address reads `/instance`, signs in as kind `client`, refreshes its token, and signs out; its device is listed (`tests/e2e/client.spec.ts`).
- [x] A fresh server is taken from nothing to a journal through the setup endpoints alone (every e2e run begins so: `ensureSetup` in `tests/support/journal.ts`; `tests/e2e/setup.spec.ts`).
- [x] `sync/push` and `sync/pull` carry a client with its own copy through a first sync a page at a time, a batch written offline, the same batch sent again, refusals one for one, and an edit and a deletion made elsewhere (`tests/e2e/client.spec.ts`).
- [x] Parity: each row of the table below is done with nothing but the API, with no session cookie and no Supabase client (`tests/e2e/client.spec.ts`, `client-resources.spec.ts`, `client-reading.spec.ts`; the archive, tokens and devices in `api.spec.ts` and `auth.spec.ts`).
- [x] Search, a day's paper and the back page through the API answer exactly as the app's own code does on the same journal (`tests/e2e/client-reading.spec.ts`: an invented journal, pulled through the API and worked out by the shared code).
- [x] Every route is in the OpenAPI document, with its query, request and answer; `docs/api.md` lists them all (`tests/unit/api.test.ts`).
- [x] A client with an API token alone hears of what another writes in well under a second, and pulls it; a change of the settings or a place is heard of as soon; a stopped token ends the stream (`tests/e2e/live.spec.ts`; the one ear, bursts, losses and leaving in `tests/unit/live.test.ts`).
- [x] Cross-origin: a call with a bearer token from another origin is answered; a cookie from another origin is not used (`tests/e2e/client.spec.ts`).

## Parity, feature by feature

| In the app                                                         | Through the API                                                                        |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Print a thought, with its place                                    | `POST /thoughts`                                                                       |
| A day's paper, and the days beside it                              | `GET /papers/:day`                                                                     |
| A story; correcting it; its earlier versions                       | `GET` and `PATCH /thoughts/:id`, `GET /thoughts/:id/revisions`                         |
| Make it the lead                                                   | `PATCH /thoughts/:id` with `pinned`                                                    |
| Throw away, take back, delete for good, what was thrown away       | `DELETE /thoughts/:id`, `POST …/restore`, `?for_good=true`, `GET /thoughts?trash=true` |
| Every paper so far                                                 | `GET /sync/pull`, `GET /thoughts?from=&to=`                                            |
| Find a story                                                       | `GET /search`                                                                          |
| The back page of any year                                          | `GET /back-page/:year`                                                                 |
| Night, place, closer names, weather, the lock and how soon it asks | `/settings`                                                                            |
| Rename a place, forget where it is                                 | `PATCH /places/:id`, `DELETE /places/:id/location`                                     |
| Take out, bring in                                                 | `/export`, `/import`                                                                   |
| The passcode, devices, signing out here and everywhere, tokens     | `/auth/*`, `/devices`, `/tokens`                                                       |
| With no signal, and in step again                                  | `/sync/push`, `/sync/pull`, `/live`                                                    |
| How the connection to Supabase is, and testing it                  | `GET /connection`, `POST /connection/test`                                             |
| Set up a new server                                                | `/instance`, `/setup/*`                                                                |
