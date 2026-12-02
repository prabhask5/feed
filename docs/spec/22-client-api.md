# 22 — The API, whole

Everything the app does can be done through `/api/v1` by another client that has been given nothing but the server's address. The web app is one client of the journal; this is the contract for any other. It is the shape of the owner's Stellar: a public description of the instance, setup through the API, a passcode sign-in that hands a client its tokens, and resources that can be kept in step.

## The promise

- **One address is enough.** A client asks `GET /api/v1/instance` and learns what the server is, whether it has been set up, how its passcode is entered, and what it can do. Nothing else has to be typed.
- **Parity.** Each thing a person can do in the app has a route, and a test that does it through the API alone. The list is at the end of this section, feature by feature, and a feature added to the app is added to it.
- **The same rules.** A write through the API is the same operation a device sends (`fd_apply_ops`): an edit keeps the version before it, a delete is the trash, the server applies an operation once.
- **Nothing new leaves the server.** The API adds no third party, and thought text goes only to the caller.

## Finding and setting up an instance

- `GET /api/v1/instance` (public, any origin): `{ name, version, api_version, configured, stage, passcode: { kind, length }, supabase_url, anon_key, features: { meaning, push, place_refine, weather }, vapid_public_key, limits }`. The Supabase fields are null until the instance is set up; they are public values, and are what a client that wants live changes subscribes with.
- Setup is the wizard's own endpoints (spec 18), open until setup is finished and the owner's afterwards: `GET /setup/state`, `POST /setup/connect` (the Supabase URL and keys, checked one by one), `POST /setup/migrate`, `GET /setup/sql`, `POST /setup/passcode`. A client can take a fresh server from nothing to a journal with these.

## Signing in

- `POST /auth/passcode` with `{ passcode, device: { name, kind } }`. A browser (`web`, `pwa`) is given its session in an httpOnly cookie, as now. Any other kind (`client`) is given `{ access_token, refresh_token, expires_at, user_id, device_id }` in the answer, and keeps them itself.
- `POST /auth/refresh` with `{ refresh_token }`: a new pair. A refresh token is used once.
- `Authorization: Bearer <access_token>` on every other call. `POST /auth/signout` ends that session; devices are listed and revoked as in spec 05; five wrong passcodes lock sign-in for everyone, as in spec 05.
- API tokens (spec 15) remain, for programs that only write and read. A session can do everything; a token cannot make tokens, subscribe a device to pushes, or change the passcode.

## Keeping in step

A client that works with no network keeps its own copy and an outbox, as the app does (spec 06), and has two routes for it:

- `POST /sync/push` with `{ ops: [...] }`: the operations of spec 06, each with its `op_id`. Answered one for one: `applied`, `replayed`, or `refused` with why. Sending a batch again changes nothing.
- `GET /sync/pull?since=<seq>&limit=`: every row of every kind that changed after `seq`, in order, with the next `seq` and whether there is more. With no `since`, the first sync: thoughts from the newest back, a page at a time, by the cursor the answer gives.
- Live changes are the instance's Supabase Realtime, with the `supabase_url` and `anon_key` of `/instance` and the session's access token, as the app listens. A client that does not listen pulls.

A client that never works offline needs neither: the resources below are enough.

## Resources

All lists answer `{ <name>: [...], more }` with `limit` and `offset`, or as said. All writes are idempotent by the `id` the client sends.

- **Thoughts**: as spec 15, and: a thought is written with its place (`place_id`, or `where: { name, lat, lng, accuracy_m }`), its sketch (`sketch: { aspect, data }`), what it answers (`reply_to`) and the card it was written under (`prompt_id`); the answer carries `weather`, `accuracy_m`, `prompt_id` and `edit_conflict` too. `GET /thoughts` also takes `pinned`, `has=sketch`, `replies`, `trash`, and `day`. `POST /thoughts/:id/restore`; `DELETE /thoughts/:id?for_good=true` (from the trash only); `PUT` and `DELETE /thoughts/:id/location`; `GET /thoughts/:id/thread`.
- **Sketches**: `POST /sketches`, `GET /sketches/:id`.
- **Places**: `GET /places`, `PATCH /places/:id`, `DELETE /places/:id/location`.
- **Settings**: `GET` and `PATCH /settings`: every setting of the journal.
- **Prompt cards**: `GET /prompts` (with which are retired), `POST /prompts`, `PUT` and `DELETE /prompts/:id/retired`, `GET /prompts/draw`.
- **Search**: `GET /search?q=` in the whole query language of spec 11, answered by the same index code the app runs, with `order`, `limit`, the count for each year, and `when` and `contents` for the doorways that are made from them.
- **Explore**: `GET /explore/today`, `/explore/riffle?seed=`, `/explore/clock`, `/explore/index`, `/explore/word?w=`; places, the sketchbook and threads are the lists above.
- **Almanac**: `GET /almanac` (the life) and `GET /almanac/:year` (a year's book), the figures of spec 12 by the same code.
- **Meaning**: as spec 14.
- **Nudges**: `GET /push/key`, `POST` and `DELETE /push/subscription`, for clients that are browsers. A client that is not a browser has no web push; it has the nudge's settings, and may remind by its own means.
- **Archive**: `GET /export`, `POST /import`.
- **The owner**: `POST /auth/passcode/change`, `GET /devices`, `DELETE /devices/:id`, `POST /auth/signout-everywhere`, `GET/POST/DELETE /tokens`.

## Conventions

As spec 15: `/api/v1`; JSON; a failure is `{ error: { code, message, retry_after_seconds? } }`; limits by address; `GET /api/v1/openapi.json` is made from the same schemas the routes check, and a test fails on a route that is not in it. Answers may gain fields; a client ignores what it does not know. Cross-origin calls with a bearer token are allowed from any origin; a cookie is only ever read from the app's own.

## Acceptance criteria

- [ ] A client given only the address reads `/instance`, signs in as kind `client`, refreshes its token, and signs out; its device is listed and can be revoked (e2e).
- [ ] A fresh server is taken from nothing to a journal through the setup endpoints alone (e2e).
- [ ] `sync/push` and `sync/pull` carry a client with its own copy through a first sync, offline writes, a replayed batch and an edit made elsewhere, ending equal to the server (e2e, against the same fake client the engine's unit tests use).
- [ ] Parity: one e2e test for each row of the table below, using nothing but the API, with no session cookie and no Supabase client.
- [ ] Search, the doorways and the almanac through the API answer exactly as the app's own code does on the same journal (the shared fixtures of specs 11 and 12).
- [ ] Every route is in the OpenAPI document, with its query, request and answer; `docs/api.md` lists them all.
- [ ] Cross-origin: a call with a bearer token from another origin is answered; a cookie from another origin is not used.

## Parity, feature by feature

| In the app                                                                | Through the API                                                                                   |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Write a thought, with place, sketch, reply, card                          | `POST /thoughts`, `POST /sketches`                                                                |
| The feed: any day, any stretch, newest first                              | `GET /thoughts`, `GET /sync/pull`                                                                 |
| Edit, earlier versions, pin                                               | `PATCH /thoughts/:id`, `GET /thoughts/:id/revisions`                                              |
| Throw away, take back, delete for good, the trash                         | `DELETE /thoughts/:id`, `POST …/restore`, `?for_good=true`, `GET /thoughts?trash=true`            |
| Place on and off, rename a place, forget where                            | `/settings`, `/places`, `…/location`                                                              |
| Search, filters, order, the histogram                                     | `GET /search`                                                                                     |
| On this day, riffle, places, clock, index, word lens, sketchbook, threads | `/explore/*`, `/places`, `/thoughts?has=sketch`, `/thoughts?replies=true`, `/thoughts/:id/thread` |
| The almanac and a year's book                                             | `/almanac`, `/almanac/:year`                                                                      |
| Prompt cards: draw, add, retire                                           | `/prompts`                                                                                        |
| Nudges: on, window, days                                                  | `/settings`, `/push/*`                                                                            |
| Meaning: on, echoes, ideas, the constellation                             | `/settings`, `/meaning*`, `/thoughts/:id/related`, `/search/meaning`                              |
| Export, import                                                            | `/export`, `/import`                                                                              |
| Theme, lock timeout, passcode, devices, sign out everywhere, tokens       | `/settings`, `/auth/*`, `/devices`, `/tokens`                                                     |
| Set up a new server                                                       | `/instance`, `/setup/*`                                                                           |
