# 22 — The API, whole

Everything the app does can be done through `/api/v1` by another client that has been given nothing but the server's address. The web app is one client of the journal; this is the contract for any other. It is the shape of the owner's Stellar: a public description of the instance, setup through the API, a passcode sign-in that hands a client its tokens, and resources that can be kept in step.

## The promise

- **One address is enough.** A client asks `GET /api/v1/instance` and learns what the server is, whether it has been set up, how its passcode is entered, and what it can do. Nothing else has to be typed.
- **Parity.** Each thing a person can do in the app has a route, and a test that does it through the API alone. The list is at the end of this section, feature by feature, and a feature added to the app is added to it.
- **The same rules.** A write through the API is the same operation a device sends (`fd_apply_ops`): an edit keeps the version before it, a delete is the trash, the server applies an operation once.
- **Nothing new leaves the server.** The API adds no third party, and thought text goes only to the caller.

## Finding and setting up an instance

- `GET /api/v1/instance` (public, any origin): `{ name, version, api_version, configured, stage, passcode: { kind, length }, supabase_url, anon_key, features: { meaning, push }, vapid_public_key, limits }`. The Supabase fields are null until the instance is set up; they are public values, and are what a client that wants live changes subscribes with.
- Setup is the wizard's own endpoints (spec 18), open until setup is finished and the owner's afterwards: `GET /setup/state`, `POST /setup/connect` (the Supabase URL and keys, checked one by one), `POST /setup/migrate`, `GET /setup/sql`, `POST /setup/passcode`. A client can take a fresh server from nothing to a journal with these.

## Signing in

- `POST /auth/passcode` with `{ passcode, device: { name, kind } }`. A browser (`web`, `pwa`) is given its session in an httpOnly cookie, as now. Any other kind (`client`) is given `{ access_token, refresh_token, expires_at, user_id, device_id }` in the answer, and keeps them itself.
- `POST /auth/refresh` with `{ refresh_token }`: a new pair. A refresh token is used once.
- `Authorization: Bearer <access_token>` on every other call. `POST /auth/signout` ends that session; devices are listed and revoked as in spec 05; five wrong passcodes lock sign-in for everyone, as in spec 05.
- API tokens (spec 15) remain, for programs that only write and read. A session can do everything; a token cannot make tokens, subscribe a device to pushes, or change the passcode.

## Keeping in step

A client that works with no network keeps its own copy and an outbox, as the app does (spec 06), and has two routes for it:

- `POST /sync/push` with `{ ops: [...] }`: up to a hundred of the operations of spec 06 (the database's own limit for one call), each with its `op_id`. Answered one for one: `applied`, `replayed`, or `refused` with why. Sending a batch again changes nothing.
- `GET /sync/pull?since=<seq>&limit=`: every row of every kind that changed after `seq`, in order, with the next `seq` and whether there is more. With no `since`, the first sync: thoughts from the newest back, a page at a time, by the cursor the answer gives.
- Live changes are the instance's Supabase Realtime, with the `supabase_url` and `anon_key` of `/instance` and the session's access token, as the app listens. A client that does not listen pulls.

A client that never works offline needs neither: the resources below are enough.

## Resources

All lists answer `{ <name>: [...], more }` with `limit` and `offset`, or as said. All writes are idempotent by the `id` the client sends.

- **Thoughts**: as spec 15, and: a thought is written with its place (`place_id`, or `where: { name, lat, lng, accuracy_m }`), its sketch (`sketch: { aspect, data }`), what it answers (`reply_to`) and the card it was written under (`prompt_id`); the answer carries `weather`, `accuracy_m`, `prompt_id` and `edit_conflict` too. `GET /thoughts` also takes `pinned`, `has=sketch`, `replies`, `trash`, and `day`. `POST /thoughts/:id/restore`; `DELETE /thoughts/:id?for_good=true` (from the trash only); `PUT` and `DELETE /thoughts/:id/location`; `GET /thoughts/:id/thread`.
- **Sketches**: `POST /sketches`, `GET /sketches/:id`.
- **Places**: `GET /places`, `POST /places`, `PATCH /places/:id`, `DELETE /places/:id/location`.
- **Settings**: `GET` and `PATCH /settings`: every setting of the journal.
- **Prompt cards**: `GET /prompts` (with which are retired), `POST /prompts`, `PUT` and `DELETE /prompts/:id/retired`. Which card is drawn today is the client's to choose from them, as it is the app's.
- **Search**: `GET /search?q=` in the whole query language of spec 11, answered by the same index code the app runs, with `order`, `limit`, where in each thought the query is answered, the count for each year, and with `when=true` when they were written (which is the word lens).
- **Explore**: `GET /explore/today?date=`, `/explore/riffle?seed=&date=` (the date is the client's own: the server does not know its clock), `/explore/clock`, `/explore/index`, `/explore/threads`; places and the sketchbook are the lists above. The riffle's draw is one function (`packages/shared/src/riffle.ts`) for the app and the API, so a seed draws the same thought in both.
- **Almanac**: `GET /almanac` (the life) and `GET /almanac/:year` (a year's book), the figures of spec 12 by the same code.
- **Meaning**: as spec 14.
- **Nudges**: `GET /push/key`, `POST` and `DELETE /push/subscription`, for clients that are browsers. A client that is not a browser has no web push; it has the nudge's settings, and may remind by its own means.
- **Archive**: `GET /export`, `POST /import`.
- **The owner**: `POST /auth/passcode/change`, `GET /devices`, `DELETE /devices/:id`, `POST /auth/signout-everywhere`, `GET/POST/DELETE /tokens`.

## How the server reads

Search, the doorways and the almanac are answered from the journal as the server holds it in memory for the API (`lib/server/reading.ts`): the shared search index and the shared almanac arithmetic, filled by the same first sync a device makes and brought up to date by `seq` before every answer. It is read as the caller, so row level security applies; it is let go after ten minutes without a question. The app never asks these routes: its own copy is on the device. A journal of 200,000 thoughts is tens of megabytes there while it is held; an instance whose API is never asked holds nothing.

## Conventions

As spec 15: `/api/v1`; JSON; a failure is `{ error: { code, message, retry_after_seconds? } }`; limits by address; `GET /api/v1/openapi.json` is made from the same schemas the routes check, and a test fails on a route that is not in it. Answers may gain fields; a client ignores what it does not know. Cross-origin calls with a bearer token are allowed from any origin; a cookie is only ever read from the app's own.

## Acceptance criteria

- [x] A client given only the address reads `/instance`, signs in as kind `client`, refreshes its token, and signs out; its device is listed (`tests/e2e/client.spec.ts`).
- [x] A fresh server is taken from nothing to a journal through the setup endpoints alone (every e2e run begins so: `ensureSetup` in `tests/support/journal.ts`; `tests/e2e/setup.spec.ts`).
- [x] `sync/push` and `sync/pull` carry a client with its own copy through a first sync a page at a time, a batch written offline, the same batch sent again, refusals one for one, and an edit and a deletion made elsewhere (`tests/e2e/client.spec.ts`).
- [x] Parity: each row of the table below is done with nothing but the API, with no session cookie and no Supabase client (`tests/e2e/client.spec.ts`, `client-resources.spec.ts`, `client-reading.spec.ts`; meaning, nudges, the archive, tokens and devices in `api.spec.ts`, `meaning.spec.ts`, `nudge.spec.ts`, `archive.spec.ts`, `settings.spec.ts`).
- [x] Search, the doorways and the almanac through the API answer exactly as the app's own code does on the same journal (`tests/e2e/client-reading.spec.ts`: an invented journal of 900 thoughts, pulled through the API and worked out by the shared code).
- [x] Every route is in the OpenAPI document, with its query, request and answer; `docs/api.md` lists them all (`tests/unit/api.test.ts`).
- [x] Cross-origin: a call with a bearer token from another origin is answered; a cookie from another origin is not used (`tests/e2e/client.spec.ts`).

## Parity, feature by feature

| In the app                                                                | Through the API                                                                              |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Write a thought, with place, sketch, reply, card                          | `POST /thoughts`, `POST /sketches`                                                           |
| The feed: any day, any stretch, newest first                              | `GET /thoughts`, `GET /sync/pull`                                                            |
| Edit, earlier versions, pin                                               | `PATCH /thoughts/:id`, `GET /thoughts/:id/revisions`                                         |
| Throw away, take back, delete for good, the trash                         | `DELETE /thoughts/:id`, `POST …/restore`, `?for_good=true`, `GET /thoughts?trash=true`       |
| Place on and off, rename a place, forget where                            | `/settings`, `/places`, `…/location`                                                         |
| Search, filters, order, the histogram                                     | `GET /search`                                                                                |
| On this day, riffle, places, clock, index, word lens, sketchbook, threads | `/explore/*`, `/search?when=true`, `/places`, `/thoughts?has=sketch`, `/thoughts/:id/thread` |
| The almanac and a year's book                                             | `/almanac`, `/almanac/:year`                                                                 |
| Prompt cards: draw, add, retire                                           | `/prompts`                                                                                   |
| Nudges: on, window, days                                                  | `/settings`, `/push/*`                                                                       |
| Meaning: on, echoes, ideas, the constellation                             | `/settings`, `/meaning*`, `/thoughts/:id/related`, `/search/meaning`                         |
| Export, import                                                            | `/export`, `/import`                                                                         |
| Theme, lock timeout, passcode, devices, sign out everywhere, tokens       | `/settings`, `/auth/*`, `/devices`, `/tokens`                                                |
| Set up a new server                                                       | `/instance`, `/setup/*`                                                                      |
