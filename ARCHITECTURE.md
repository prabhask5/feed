# Feed: architecture

Feed is a self-hosted, single-owner home for passing thoughts, kept for a lifetime. It opens to a blank page; the thoughts of a day are that day's newspaper. Two constraints outrank everything: **writing never waits** (from the icon to a cursor, from a thought to the next blank page), and **no thought is ever lost**.

This document describes how it is built. What it must do is in [`docs/spec/`](docs/spec/README.md); the rules for changing it are in [CLAUDE.md](CLAUDE.md); the commands in [docs/development.md](docs/development.md).

## Contents

- [The system at a glance](#the-system-at-a-glance)
- [Workspace](#workspace)
- [One page](#one-page)
- [The stage](#the-stage)
- [What a day looks like](#what-a-day-looks-like)
- [The on-device store and sync](#the-on-device-store-and-sync)
- [What is counted, and where](#what-is-counted-and-where)
- [The app on a Home Screen](#the-app-on-a-home-screen)
- [The database](#the-database)
- [Setup, sign-in and the API](#setup-sign-in-and-the-api)
- [Invented journals and the demo](#invented-journals-and-the-demo)
- [Configuration](#configuration)
- [Image and deployment](#image-and-deployment)
- [Testing and CI](#testing-and-ci)
- [Outside programs](#outside-programs): what each was found to do, with its version
- [Glossary](#glossary)

## The system at a glance

```
 browser (iPhone's Home Screen, phone, computer)       the container (one Next.js standalone server)
 ┌─────────────────────────────────────────┐  HTTPS   ┌─────────────────────────────────────────┐
 │ one page: the blank page, and the other │ ───────▶ │ /, /demo, /signin, /setup: static pages │
 │   sheets, moved by the stage            │          │ /api/v1: setup, sign-in, and the whole  │
 │ IndexedDB: all of the journal, and what │          │   journal for other clients             │
 │   has not been sent                     │          │ jobs: migrations, place names, weather, │
 │ workers: sync, search, counts, places,  │          │   the purge                             │
 │   the lock, the archive, drawings       │          │ /data: configuration, secret, sessions  │
 │ service worker: page, code and fonts    │          └───────────────────┬─────────────────────┘
 └──────────────────┬──────────────────────┘                              │
                    │   the owner's own Supabase (Postgres, auth, Realtime)
                    └───────────────────────────────▶ rows, under row level security ◀┘
```

The device talks to Supabase itself to keep in step; thoughts written in the app do not pass through Feed's own server.

**Tech stack:** TypeScript (strict), pnpm workspaces and Turborepo, Next.js (App Router, standalone output) with React, Vitest, Playwright (Chromium, WebKit, Firefox), axe for accessibility. Every runtime dependency, and why, is in [spec 20](docs/spec/20-dependencies.md): there are eight.

## Workspace

Internal packages export TypeScript source and are compiled by Next; there is no per-package build.

| Path                 | What it is                                                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/web`           | The app: `components/edition` (every sheet), `lib/client` and `lib/edition` (the page's side of the store, the lock, place), `lib/server` (the server's half), `workers`, `sw` |
| `packages/press`     | How The Edition looks and moves, with no React: the stage, the movements, pictures, the crossword, the size of a headline                                                      |
| `packages/shared`    | Pure logic: how a day is laid out, the back page, search, time zones, the sky, places, the archive's formats, the API's schemas, invented journals                             |
| `packages/local`     | The on-device store: IndexedDB schema and its upgrades, writes with the outbox, the sync engine, the transport to Supabase, the search index                                   |
| `packages/db`        | The SQL migrations (`migrations/*.sql`), embedded in a module by `pnpm db:bundle`, and the runner that applies them under an advisory lock                                     |
| `packages/ink`       | Drawings from before The Edition: the stroke model, its encoding, and the outline of a stroke                                                                                  |
| `packages/ui-tokens` | `papers.json`, and the CSS made from it: a paper and an ink for each day of the week, by day and by night                                                                      |
| `dev/supabase`       | A small Supabase-compatible stack for tests and local development                                                                                                              |
| `tests/`             | Every test, and the approved design they hold the app to                                                                                                                       |

## One page

`next.config.ts` answers every address of the app with the same static page, `app/page.tsx`: the blank page to write on. It is all that is needed to write, and nothing of the owner's is in it.

1. **Before any code has loaded** two short scripts in the page do what cannot wait: one says whether the device is locked and whether it is night (`lib/client/lock.ts`, `lib/client/theme.ts`), the other puts today's date, paper and count on the page and gives the field the cursor (`lib/edition/today.ts`).
2. **`components/edition/app.tsx`** takes over the page as it is, keeping what has been typed. It holds which sheet is on show, reads the address (`lib/edition/address.ts`) and calls the stage. The browser's own history is the only router: `go()` changes the address and asks for the movement that leads there.
3. **Everything else is fetched once the page is at rest** (`lib/client/rest.ts`): the other sheets are one chunk (`components/edition/sheets.ts`), and with it come the store's reading half and the workers. An address that names another sheet fetches them at once, and that sheet is the first thing shown.

What a sheet shows is read by `lib/edition/read.ts` from the store, as plain data: a day laid out, a story, the months, a year. React draws it; it never moves it.

On a stage of 900 px or more the blank page stays on the left. The stage says how wide it is by a container query, and not the window.

## The stage

`packages/press/src/stage.ts` is one class over the browser's own animations. A sheet is an element with `data-view` in the stage; the stage alone decides which is hidden. Beside the sheets is an empty layer, `.air`.

- **What flies is a copy.** To fold, turn, throw or lift a sheet, the stage clones it into the air, hides or shows the real one at once, and moves the clone. When a movement ends or is cut short the clone is removed, and what is on the stage is already right.
- **A page covers a page.** `cover` is the way between any two sheets that are not each other's front and back, or a paper and its place in the rack: the next one comes from the left, on a computer from under the blank page, and the one that is there stays, and dims. Only a day that a finger brings comes from the finger's side.
- **`move` leaves nothing behind**: when it ends, the element is what its styles say. So something that has faded, or turned away, would be back until it is taken out of the page; `moveAway` is for those, and hides it in the same breath.
- **A second press wins.** `hurry` finishes every movement that is running, and the next one starts from where things are.
- **Sizes are read once**, before anything moves, and only `transform`, `opacity` and `clip-path` are changed after that, so a movement never makes the browser lay out the page. A story that opens is its headline carried from its place on the page to its place at the top, with what is around it faded.
- **`read(sheet, ready)`** is the only loading state: nothing for 120 ms; then the page's own shape as blind type with a roller going over it; and when the words are there they are printed from the top within 480 ms.
- **`motion.ts`** has every time (`TIMES`) and curve (`CURVES`) in one place, `setPace` for slow motion, and the rule for `prefers-reduced-motion`: everything arrives at once.
- **`rotary.ts`** is the press of a first sync, which lets papers fall as they are brought in.

`/design/press` is the pressroom: every movement by itself, on invented words.

## What a day looks like

- **The layout.** Which thought leads is decided in `packages/shared/src/edition/paper.ts`. How the others fill the page is counted in `fill.ts`, from how high each is: every story goes to the column with the most room, and on a computer the oldest give up their words, one at a time, until the page need not scroll. `components/edition/front.tsx` sets the stories once where nobody sees them, to measure them, and then in their columns, all before the page is painted; it does so again when the page has another size. If not even two whole stories fit, the page is set closer (`data-close`). The API cannot measure, and lays a day out by the number of letters (`layOut`).
- **A list the server knows** (`arriving.tsx`, `packages/press/src/lists.ts`): devices and tokens. How many there were the last time is kept on the device, so that the list has its height, in blind type, until the answer comes; then each line is printed over its own shape. What was read since the page was opened is there at once, and is read again behind it.
- **The picture** (`scene.ts` decides what it is of; `packages/press/src/picture.ts` draws it): the hour, the moon, the weather and the kind of place, drawn in tones and then printed as a screen of dots on a canvas, in the ink of the day. It is inked in once when a paper is first seen.
- **Type** (`packages/press/src/type.ts`): a headline's size follows from its length alone, so that it is known before anything is laid out. The four faces are subsets made by `pnpm fonts`; the name's own face is inside the CSS (`name.css`), since the name must be there with the first frame.
- **Papers** (`packages/ui-tokens/papers.json`): two colours a day of the week, by day and by night, from which the rest are worked out (`src/papers.ts`). A test holds all of them to WCAG AA.

## The on-device store and sync

The device is the first home of a thought (`packages/local`). The page reads and writes IndexedDB and nothing else; a worker does the talking.

- **The store** (`store.ts`, `schema.ts`, `idb.ts`). A thought is the server's row, column for column. A write puts the row and its operation into the outbox in one transaction and is saved when that commits; printing a thought lets go of its draft in the same one, so a thought is never both. The schema is a list of upgrades, one per version, never edited once shipped.
- **The engine** (`sync.ts`) sends the outbox in order, a hundred at a time, and pulls: a first sync from the newest thought back, then by `seq`. A page of a pull is written with its cursor in one transaction. No network: it waits a second, doubling to half a minute. Signed out: the outbox is kept. Refused: the operation is put aside with the reason, which the story's page shows.
- **The server's side** is three functions in Postgres (migration 0002): `fd_apply_ops` applies each operation exactly once, `fd_pull` and `fd_pull_initial` hand out rows. The device calls them over PostgREST with the owner's token (`supabase.ts`), and listens on Supabase Realtime only to know when to pull.
- **One sender.** Every tab starts `workers/sync.worker.ts`; the one holding the `feed-sync` lock runs the engine. Tabs tell it when there may be something to do, and the store tells every tab which thoughts changed.
- **The wire** (`wire.ts`, spec 24). What the worker asks goes through a `fetch` that counts it, and the live channel says when it opens, is lost, or carries something. Settings → Connection asks the worker for the count over the tabs' channel (`{ kind: "look" }`) once a second, only while it is seen: a settings page that is left stays in the tree, out of sight, so it watches for its own sheet with an `IntersectionObserver`.
- **What the page does with a change** (`app.tsx`): its own is shown at once; another device's waits behind a message when the paper being read would change, and is counted without a word when it would not.
- **Place** (`packages/shared/src/geo.ts`, `lib/client/where.ts`). A spot is named on the device from a packed list of the world's towns (`public/geo/places.bin`, 2.4 MB, made by `scripts/places.ts` from GeoNames): towns are sorted into one-degree cells, and a lookup reads only the cells a 25 km circle can reach. The store decides which place a fix is at (within 150 m of one it knows, or a new one) inside the thought's own transaction.
- **Export and import** (spec 15): `workers/archive.worker.ts` does both. An export reads two thousand thoughts at a time, writes each as a line of JSON into pieces of about a megabyte and each day as a Markdown page, and hands back one zip (`packages/shared/src/archive/zip.ts`). An import answers a preview first, and brings in five hundred thoughts to a transaction, each with its operations (`packages/local/src/bring.ts`).
- **Drawings** (`packages/ink`, spec 09) are read in `workers/ink.worker.ts` into the paths they are drawn with.
- **Tests without a database** run the engine against `tests/support/fake-server.ts`, a server in memory that keeps the real one's rules and fails as a network does; the SQL tests hold the real functions to the same rules.

## What is counted, and where

Nothing that grows with the journal is done on the page.

- **The months and the back page** (`workers/back.worker.ts`): how many thoughts each day has, its lead's first words, and a year's crossword and clues. Every row written on the device carries a growing `changed` number, and the worker asks only for the days with rows after the last one it saw, so a new thought costs one day and not a lifetime.
- **Search** (`packages/shared/src/search/`): `fold.ts` makes words of a text (the SQL function `fd_tokens` is its twin), `query.ts` reads the query language, `match.ts` says the plain way whether a thought answers and what to mark, and `index.ts` is the incremental index that must answer as `match.ts` does; property tests hold it to that. `packages/local/src/search.ts` keeps the index in the store and learns only what changed; `workers/search.worker.ts` holds it in memory and answers every letter.
- **The papers of forty years** are a list of months, each given its height from its number of days, so that the page is as long as it will be from the start. Only the months near the window have their papers in the page.

## The app on a Home Screen

- **The service worker** (`apps/web/sw/sw.ts`, built after `next build`) keeps one cache per build: the pages, every file, the fonts, the workers and the icons. Every address of the app is answered with the one page from it. A new edition waits, and the page says so (`lib/edition/new-edition.ts`). The cache of the edition before it is kept for a window that is still of that one: no window is loaded again by itself.
- **Installable**: a manifest, icons, and launch images for sixteen iPhone and iPad screens by day and by night, all drawn by `pnpm icons`.
- **The lock** (`components/edition/lock.tsx`, `lib/client/lock.ts`). The device decides by itself whether it is locked, from when it was last on screen. A locked app has no sheets in it: they are taken out of the page and not covered. The passcode is checked against the device's own argon2id verifier in `workers/lock.worker.ts`; a passkey by the browser (`lib/client/passkey.ts`), against the ids the server last told of. The picture on it is `stand.tsx`, drawn for the size of its place, so that nothing of it is ever cut.
- **The keyboard** (`lib/edition/keyboard.ts`): the stage is made as tall as what the keyboard leaves, so the key that prints is above it.

## The database

Rules live in Postgres. `packages/db/migrations/0001_core.sql` creates every table of spec 04, each with row level security (`user_id = auth.uid()`), prefixed `fd_` so that Feed can share a Supabase project with other apps.

- **The pull cursor.** Every synced row gets a new `seq` from one sequence on every insert and update, and a device pulls "everything after the seq I have". A transaction that writes a synced table first takes a lock it holds until it commits, so the order of seqs is the order of commits and a pull never misses a row.
- **A thought's day** is `local_date`, generated from the moment it was written and its own time zone. **An edit** is kept: a trigger writes the previous version to `fd_thought_revisions`, which nothing may change. **A hard delete** leaves a tombstone.
- **Shared rules have shared fixtures.** Tags (`fd_tags` and `packages/shared/src/tags.ts`) and the day and hour of a moment in a zone are computed in both SQL and TypeScript; `tests/fixtures/` holds one set of cases that both must agree with.
- **One lead a day**: `thought.pin` takes the lead from the thought that had it, in the same statement (migration 0012).
- Migrations are idempotent and immutable once shipped. The runner applies them at boot; the whole set can also be pasted into a SQL editor.

## Setup, sign-in and the API

Everything here is in `apps/web/lib/server`, and none of it is asked by a sheet that shows thoughts: those read the device's own store.

- **Configuration** (`config.ts`, `crypto.ts`, `secret.ts`, `paths.ts`) is one file, `/data/config.json`, encrypted with AES-256-GCM under a key derived from `APP_SECRET` (or a secret generated into `/data/secret`). Environment variables win over it value by value. `stageOf` says how far setup has come: connect, database, passcode, complete.
- **Setup** (`setup.ts`) checks a Supabase connection, runs migrations by whichever way in the instance has (the connection string, pg-meta, or the owner pasting SQL), and creates the hidden owner. `boot.ts`, started from `instrumentation.ts`, applies `RESET_PASSCODE` and migrates at every start.
- **Sign-in** (`auth.ts`, `sessions.ts`, `passcode.ts`, `lockout.ts`). The passcode is an argon2id hash; a correct one signs the hidden owner in to Supabase. The browser gets a key in an httpOnly cookie and asks `/auth/session` for a short-lived access token; the refresh token behind the key is the server's to keep (`sessions.ts`, `/data/sessions.json`), because a browser that is one answer behind twice would have its session ended (§ Outside programs). The lockout is a file, so a restart does not lift it. **Passkeys** (`passkeys.ts`) are checked by `@simplewebauthn/server`; the public keys lie in the configuration, the challenges in memory for five minutes, each good for one answer. `authenticateOwner` guards what no API token may do.
- **Who is calling** (`authenticate`): a bearer token that is either the owner's own session, checked at the auth server on every call, or an API token, looked up by its hash and then acting through a session the server holds. Either way the caller's Supabase client is the owner's, under row level security.
- **The API's shape** is `packages/shared/src/api.ts`: zod schemas and the list of routes, from which `/api/v1/openapi.json` is made. It is the whole of what the app does (spec 22): `lib/server/thoughts.ts` writes by the device's own operations, and `lib/server/reading.ts` answers a day's paper, search and the back page with the shared code the device runs, over a copy of the journal filled by `fd_pull_initial` and kept current by `fd_pull`, held only while the API is being asked. `http.ts` wraps every handler: the limit per address, the refusal of another site's request, and the one error envelope.
- **The proxy** (`proxy.ts`) decides which page opens (setup until set up, sign-in without the cookie, the demo and the pressroom always) by looking at nothing but the configuration and the presence of the cookie, and adds the Content-Security-Policy, which names the owner's Supabase. The other headers are in `next.config.ts`.
- **Real time for other clients** (`live.ts`, spec 22): `GET /live` is a stream that says up to which `seq` there is something to pull. One `Hub` in the process holds the one Realtime channel (the device's own `listen`) and the look every three seconds. Next.js packs what it answers unless it says `no-transform`, and waits for open answers when it is told to stop, so the streams are ended on `SIGTERM`.
- **The connection** (`connection.ts`, spec 24): what Settings → Connection shows of the server's side, and the checks of setup run again on what was saved.
- **What the server asks of others** (`outside.ts`): closer place names and the weather, written against the few rows they need and a `Net` (fetch, wait, clock), so that unit tests play both the database and the outside world. `jobs.ts` runs them, and the purge, once an hour.
- **Screens**: `components/edition/setup.tsx` and `sign-in.tsx`, sheets like any other.

## Invented journals and the demo

`packages/shared/src/seed/` makes invented journals from a seed and a last day: `small` (2 years), `demo` (10 years, about 12,000 thoughts, written to read like a real person's decade) and `large` (40 years, 200,000 thoughts) for speed. The words come from an invented corpus and templated variety. The invented life is lived in three homes in turn (Portland, Edinburgh, Kyoto) with trips elsewhere, so journals cross time zones and clock changes.

**A journal is a pure function of its specification, and so is each day**: `generateDay(spec, date)` returns one day without building the rest.

**Demo mode** is the app itself, under `/demo`, with everything around it invented:

- `lib/demo/door.ts` is the way in and out. `DEMO_SCRIPT` runs before anything else of the page: it marks the page (`data-demo`), sends every other address in the tab to the one under `/demo`, and puts the demo's server in the place of `fetch` for whatever is not a file of the app. So no mistake further on can reach the owner's server.
- `lib/demo/world.ts` is the server, the network and the map. The API is answered on the page (`lib/demo/server.ts`); the thoughts are kept by `workers/demo.worker.ts`, where the app's own sync engine talks to `MemoryServer` (`@feed/local/memory`), the server in memory that the unit tests hold the engine to. The newest days are put on the device first, so that today's paper is there at once, and the ten years behind it.
- What a device keeps for itself (`localStorage`) is kept in the tab: `kept()` in `lib/client/demo.ts`. Anything new that is kept there goes through it. The store has another name, and so has the channel its tabs talk on.
- `components/demo/demo-slip.tsx` is the sign, the list and what lies over the page; `journeys.ts` is what is played: a journey is a name, the journal it opens with, and moments, each with the line that is said and what is done. A moment with a `part` begins one. What is done goes through `hand.ts`, which presses the app's own keys, types letter by letter on a stand-in keyboard (as tall as an iPhone's), and swipes, with a dot where the finger is. What life does goes through the invented world (`happens`, `elsewhere`, `signal`, and what `server` in `lib/demo/server.ts` is told to do wrong).
- `player.ts` plays them, and is not React's: the bar reads from it, on every frame, how far it is. `bar.tsx` is the bar, `line.ts` the shape of its line at every step between straight and curled up, and `parts.ts` how a journey is cut. **How long each moment takes is measured**, by `pnpm demo:lengths`, and kept in `lengths.json`: a journey that has been changed is measured again (a test says so).
- **It stands still at a touch, whatever is moving**: while a journey plays, `lib/demo/clock.ts` is in the place of `setTimeout`, `requestAnimationFrame` and `performance.now`, and holds them together with every running animation. `forward` lets half a minute pass at once.
- **A jump is the same journey in a hurry** (`rush`): the clock goes sixty times as fast, animations are finished as they start, the hand does not travel, and the invented server answers at once. What is really worked out (a passcode's hash, the ten years coming in, a search) takes as long as it does. A moment whose outcome nobody needs further on says so with `passed`. Forward it goes on from where it is; back it opens the journey anew. `fd-demo-jumps` in `sessionStorage` holds how long each took.
- Where a journey is lies in `sessionStorage`, since signing in, setting up and a new edition open the page anew, as they do in life; `leaves` says what journal the next page opens with. The sheet with a name and the bar are on that page from its first paint (`DEMO_SCRIPT`): the bar as a picture of itself (`keepBar`), until the real one is there. `fd-demo-quick` (0.15, say) hurries everything, more than 1 slows it, movements as well; `fd-demo-over-0` holds what the first journey could not do and how long its moments took.

**Demo-only mode** (`FEED_DEMO_ONLY=true`) sends every address to the same one of the demo. It is what previews of pull requests run, so that one can never touch a real journal. The value is read through a computed key at run time, so the build can't inline it.

## Configuration

`packages/shared/src/configuration.ts` is **the one list** of every environment variable the server reads, with what each does and what happens when it is unset. `docs/configuration.md` is generated from it (`pnpm docs:config`; CI fails when the committed file differs), and `.env.example` and the compose file are checked against it by a unit test. No variable is required.

## Image and deployment

The JavaScript is the same for every architecture, so it is built once on the build machine (`--platform=$BUILDPLATFORM`), and only the runtime stage is made per architecture. The runtime is `node:26-bookworm-slim`, runs as `node`, exposes 3000, keeps its state in a `/data` volume, and has a `HEALTHCHECK` on the health endpoint. `docker compose up --build`, or any host that builds the `Dockerfile`, with HTTPS in front. Serverless platforms are not supported, because the configuration lives on disk and jobs run in the server.

## Testing and CI

What each layer proves is in [spec 19](docs/spec/19-testing-ci.md). Two of them are unusual:

- **The app beside its design** (`tests/board`). The design is a working prototype that the owner approved, kept in `tests/board/approved`. `support/pair.ts` opens it and the app in two pages of one browser with the same thoughts, and `support/clock.ts` replaces the clock of both, animations included, with one the test turns by hand. A movement is started in both, the clock is moved a step at a time, and each frame of the one is held against the other. There are no baselines: nothing but the app can make the two differ.
- **The invariants** (`tests/e2e/support/invariants.ts`) are checked at the end of every browser test, on whatever is on screen.

**CI** is [prabhask5/standards](https://github.com/prabhask5/standards). It finds the unit tests, format, lint, types, unused code, links and the image by itself; `tests/ci.toml` declares the rest. The browser suite is split over several machines by what its tests took lately. What measures frames and memory runs on `main` and at night, not on a pull request: on a machine that changes from run to run it said more about the machine than about the change. `ci / required` gates merges into `main`, which takes squash-merged pull requests only.

## Outside programs

What other programs were found to do, each with the version it was checked against.

- **Next.js 16.4.6 with React 19.3.1** (Turbopack build). An empty App Router page downloads 131.5 KB of JavaScript (gzip); the webpack build is within 1 KB of that. Starting the runtime on a cold load is one main-thread task of 50 to 60 ms on an Apple-silicon laptop, attributed to the React DOM chunk and finished before `load`. The proxy (`proxy.ts`) runs in the Node runtime and reads `process.env` at request time in the standalone server.
- **Firefox 159, as shipped with Playwright 1.65.1**. A `<section aria-labelledby>` naming itself by a heading inside it, within a long list, crashed the page when axe-core read the accessibility tree. Sections are named with `aria-label`. On a face that is turned away, with `backface-visibility: hidden`, it (and Safari on iOS 26) goes on showing what has a layer of its own (the keys, which have a transition of `transform`), mirrored: seen in the owner's Firefox on a Mac, 24 December 2026. So each face of a turn is also made transparent for the half that is not its own. Mobile WebKit in Playwright has no mouse wheel; tests scroll with `window.scrollBy`.
- **WebKit, as shipped with Playwright 1.65.1**. A second `page.goto` within about a second of a page's load, while that page is still busy (a link prefetch, a scan of the archive), can leave the new document at `readyState: "interactive"` for ever: every resource done, `load` never fired. It happens on the plain home page too, and not when a second passes between the two or when requests are routed (which turns the HTTP cache off). Tests give each address its own page. It happened too when the app itself navigated from a busy page. What waits for the page to be at rest now starts after three seconds regardless (`lib/client/rest.ts`). Whether Safari itself ever does this is not known. `ResizeObserver` reports "loop completed with undelivered notifications" as an uncaught error when its callback re-renders through React; what it leads to is written straight to the page instead.
- **Postgres 15.x (the local stack's `postgres:15-bookworm`)**. `timestamptz at time zone text` and a cast to `date` are immutable, so `local_date` can be a generated column; `unaccent()` is not, and is wrapped. A `before ... for each statement` trigger runs before any row is locked, which is why the seq lock is taken there. In a regular expression `\\s` and `\\w` follow the database's locale; the tag rule spells its classes out.
- **Supabase auth (GoTrue v2.198.0), PostgREST v16.6, postgres-meta v0.100.1 (the local stack)**. `auth.admin.signOut(jwt, "global")` ends every session of the token's user; deleting a row of `auth.sessions` ends that one session, and `getUser` refuses its access token from then on. Signing in with a password a second time makes a second session and leaves the first. A refresh token that was just replaced is still taken: it gets the one that replaced it, however long ago that was. One that is two behind is "Already Used" (400, `refresh_token_already_used`), and the whole session is ended with it, the newest token too. Two answers in one second carry the same access token. pg-meta's `POST /pg/query` runs the whole migration set for the service role. The Supabase clients on the server are untyped until the table types are generated.
- **Playwright 1.65.1 cookies and console**. A cookie deleted by an answer to `page.request` (the API client) is deleted in Chromium's and Firefox's browser and stays in WebKit's, so tests sign out from the page (`fetch`). Chromium writes "Failed to load resource" to the console for every 4xx answer, wanted or not; the console invariant lets the API's refusals through. Next's route announcer is a second `role="alert"` on every page.
- **Filling a path on a canvas (Chromium 1255)**. One path with 11,500 dots in it took 93 ms to fill; the same dots as a path for each of their rows, 29 ms. The picture of a day is filled row by row, and one that is being inked only draws the rows the roller is on.
- **Counting shifts (Chromium 1255)**. An element that is laid out elsewhere and moved back to where it was by an animation begun in the same frame is not a layout shift; its container, which is not moved itself, is counted, and so is a canvas. The invariants excuse what glides (`tests/e2e/support/invariants.ts`).
- **React 19.3.1 effects**. A passive effect of a component can run after the first input event that reaches a listener added in its layout effect; anything that must be in place before the first keystroke is done in a layout effect.
- **Supabase Realtime v2.174.0 (the local stack)**. A Phoenix channel over a WebSocket at `/realtime/v1/websocket?apikey=…&vsn=1.0.0`; joining `realtime:<any name>` with `config.postgres_changes` and `access_token` in the payload is answered `phx_reply` at once, and `system` "Subscribed to PostgreSQL" two to four seconds later; a change before that is not delivered. Heartbeats go to the topic `phoenix`. PostgREST answers a browser's preflight for any origin and any header.
- **Supabase Realtime v2.174.0 on hosted CI runners**. For a minute or two at a time a joined channel delivered no `postgres_changes` to a second device (three tests in a row, their retries too), then delivered again; in a different browser's job each run, never on the laptop. What the server was doing then has not been found. The device does not depend on it: it pulls every 15 seconds while it listens.
- **Nominatim (nominatim.openstreetmap.org, asked on 2026-12-01)**. `reverse?format=jsonv2&zoom=16&addressdetails=1` answers an `address` object whose parts vary by place: for a street in London `road`, `suburb`, `city`, `state`, `postcode`, `country`; no `neighbourhood`. The job takes the first of `neighbourhood`, `quarter`, `suburb`, `hamlet`. Its usage policy (one request a second, an identifying `User-Agent`) is the job's rate; not load-tested against it.
- **Open-Meteo (asked on 2026-12-01)**. `hourly=temperature_2m,weather_code,wind_speed_10m` with `start_date` = `end_date` and `timezone=UTC` answers 24 values each, in °C, WMO code and km/h. The forecast endpoint answers for days in the past (three days back was tried). The archive endpoint answered 500 `{"error":true,"reason":"Something went wrong."}` for three and six days back, and once for the day before, so a 500 there means "not this day" and not "stop".
- **Postgres 15 `unaccent` and `lower` (the local stack)**. `lower(unaccent(text))` agrees with JavaScript's lower-casing and NFD mark-stripping on every fixture of `tests/fixtures/tokens.json`, Greek, Cyrillic and `İ` among them, with nine letters that do not decompose (`ß æ œ ø đ ð ł þ ı`) spelled out on the TypeScript side.
- **A worker's `navigator.onLine` (Firefox 159 of Playwright 1.65.1)**. After `context.setOffline(true)` and then `false`, a dedicated worker's `navigator.onLine` stays false and it gets no `online` event, while the page gets both. In Chromium the worker's own flag goes false at once, and the page's `offline` event comes a moment later: a worker that waited for the page sent a thought into a network that was meant to be off. So the sync worker stops when either says the network is gone, and takes the page's word that it is back only when the page said so after the worker last saw the network for itself (`workers/sync.worker.ts`). Whether Firefox itself leaves a worker's flag false is not known.
- **The owner's server and self-hosted Supabase (December 2026)**. Two things the first deployment met. The Supabase's database container was on `supabase_default` and Feed on another Docker network, so the name `supabase-db` did not resolve from Feed (`getaddrinfo ENOTFOUND`) until the database was attached to the other network. And that Supabase's gateway does not offer `/pg/query` to the service role, so with no connection string setup could only show the SQL to paste. `DATABASE_URL` in the environment is the way to give the connection string afterwards.
- **Cross-document view transitions (Chromium of Playwright 1.65.1, hosted runners)**. With `@view-transition { navigation: auto }` on every page, the offline layer's sign-in on the pad was still at "checking…" five seconds after the last digit, twice in a row in CI, and passed six times in six on the laptop. With the fade only on the pages that have the bar of tools, it passed; but then going from a page with the fade to one without (signing out, to the sign-in page) was an uncaught "Transition was aborted because of invalid state. ViewTransition opt-in disabled" on the page, in Chromium. Feed has no page fades. What the browser was waiting on was not found.
- **Postgres 15 `pg_timezone_names`** is a view that reads the zone files each time: 64 ms a query on the local stack. Never in a trigger.
- **Next.js 16.4.6 standalone** serves a file under `public/` from disk at each request, so a file replaced there is the one served next.
- **Console messages that are not faults (Playwright 1.65.1)**. WebKit: a `fetch` cut off by a reload is "Fetch API cannot load … due to access control checks", the same words as a real refusal (also for the app's own `/api/v1/` as a page moves on, where a refusal cannot happen: the page's own origin); closing a WebSocket before it has opened is logged as an error; a request with the network off is "WebKit encountered an internal error". Registering a service worker with no network is logged as an error in every engine. Firefox: "Failed to load ‘…’. A ServiceWorker intercepted the request and encountered an unexpected error", for the page's icons or a script chunk, in a test that goes from page to page quickly, with and without the network. It fits a request cut off by the next navigation; that it is that, and not the worker failing, has not been shown.
- **IndexedDB (Chromium, WebKit and Firefox of Playwright 1.65.1; fake-indexeddb in unit tests)**. A row that lacks a part of a compound index's key is left out of that index, which is how the trash stays out of `page_at`. A write waits for every read transaction on the same store that was opened before it, so a long read in one worker delays a save on the page: so workers read what has changed, and by index.
- **Frames withheld from an idle page (Chromium of Playwright 1.65.1, with `--disable-frame-rate-limit --disable-gpu-vsync`)**. With the frame rate uncapped a page makes thousands of frames a second (47,003 in a ten-second fling of the large demo on an Apple-silicon laptop). Now and then no frame comes for a while: about once in fifteen flings of the large archive on the laptop (1.5 s, and 0.35 s), and on hosted runners long enough to run a 30 s test out of time, four times in one day, with the page still answering. A trace of one such gap shows a compositor raster task (`TaskGraphRunner::RunTask`) that took 1,499 ms and used 2.5 ms of processor: it was waiting, not working, and the page's main thread ran no long task. The perf harness tells such a gap by its length (a tenth of a second or more; on the laptop they have been 0.22 s, 0.35 s and 1.5 s) with no long task of the page inside it, measures again up to three times, and writes how often (`scrollWithheld` in `perf.json`). What the raster task waits on has not been found. Whether Safari on an iPhone ever does the like is not known; it has a capped frame rate.
- **Chromium, as shipped with Playwright 1.65.1**. The Long Tasks and Layout Instability APIs exist only here. A process the machine does not run for a moment is a long task too: stopped for 180 ms, it reports one of 181 ms with no script in it and nothing drawn (`renderStart` 0), so the e2e invariant lets one such pause through and reports the second. Under device emulation every layout-shift entry in the first half second after a navigation has `hadRecentInput: true`, so the e2e invariant keeps its own record of input. With `--disable-frame-rate-limit --disable-gpu-vsync` a page at rest still gets a frame every 18.7 ms. A child's bottom margin collapses through a row with no bottom padding, so the row's border box is shorter than the room it takes. Playwright's fake clock runs `requestAnimationFrame` from timers, which shows up as long `setTimeout` tasks. Playwright's trace recorder adds main-thread tasks over 50 ms to the page it records, and its fake clock empties `performance.getEntriesByType`, so the invariant reads the time of `load` from the event itself.
- **`light-dark()`, and what the build makes of it (Next.js 16.5.3 with Turbopack)**. The build writes `light-dark()` out as custom properties that a `color-scheme` rule switches, and a custom property that uses one is settled where it is declared, not where it is used. A sheet by night on a page by day therefore has to carry its paper's class itself: `.stage` and the layer of a computer's spread have one of their own, and do not inherit the page's. A canvas cannot read such a colour with `getPropertyValue`: it is set as a `color` first and read from there (`packages/press/src/drawing.ts`).
- **A keyboard, safe areas and touch under test**. No browser Playwright drives raises a keyboard or has safe areas. The keyboard is played by a `visualViewport` that says it is shorter; the insets are read through `--inset-top` and `--inset-bottom`, which tests set to an iPhone's 59 and 34 points. That a real iPhone does the same in the installed app is not checked.
- **A field and the iOS keyboard**. A phone brings its keyboard up only for a field that is given the cursor inside the press itself. So a blank sheet that comes up is already under the page, and is given the cursor before it moves (`Stage.raise`). At a launch nothing has been pressed, so the first tap is the owner's. Written from the platform's documentation; on a real iPhone it is the owner's to see.
- **Long tasks with no script in them (Chromium of Playwright 1.66.1, two processors)**. On a machine with two cores the Long Tasks API reported tasks of 52 to 74 ms while a first sync was writing; a trace shows the main thread waiting for the compositor, with no script and no layout longer than 30 ms.
- **Black where a sheet is cut off (Safari on iOS 26, and WebKit's source of December 2026)**. A layer that WebKit takes for opaque is filled with black where nothing is painted. It asks what lies in the layer's own stacking context, and passes over what cuts that off when it is no stacking context itself: a whole sheet in a box that shows its upper half (`.half`) was taken for a whole sheet. Whatever shows a part of a sheet has `isolation: isolate`. The browsers under test do not show it.
- **The height of the page while a keyboard goes (Safari on iOS 26)**. `visualViewport.height` is still the small one when a press leaves the field, and says so a moment later. What is measured in between is measured by a keyboard that is on its way out: `putAway` (`keyboard.ts`) gives the stage its height back first.
- **A page that is left (WebKitGTK 2.52 and iOS 27)**. Safari keeps a page that is left, frozen, for the way back. What it had begun in IndexedDB as it was left (`pagehide`) never ends, because the page is not there to hear that a request has been answered, and a worker of it keeps its Web Locks: the next page of the app waits for both for ever. So the draft that is kept then ends its transaction itself (`commit()`), the workers that read the store are ended with the page, and a page that is come back to is loaded anew. Playwright's WebKit keeps no pages, and shows none of this.
- **The strip behind an iPhone's clock (iOS 26.5 and 27 in Apple's simulator from the Home Screen, an iPhone 18 Pro, and WebKit's source of December 2026)**. With `statusBarStyle: "default"` the page begins under the strip (402 × 812 of 874 points, `safe-area-inset-top` is 0), and iOS paints it, in one of two ways. With something `position: fixed` at the page's top (nearly as wide as it and over 10 points tall) the strip takes its colour, the page is sharp to its edge, and after the first touch the strip keeps what it took: a page that got dark had a light strip. With nothing fixed there the strip is `body`'s background, always; iOS 27 then gives it a soft edge, which blurs the first 32 points of the page, most at the top. So the stage is `absolute`, what is under it does not scroll, and on an iPhone's Home Screen nothing stands in the first 34 points (`[data-home]` in `edition.css`, set before the page is painted where `navigator.standalone` is true): what is scrolled goes away in them. `black-translucent` puts the page under the clock, whose figures then lie on whatever is there and are not always legible. iOS 27 also moves the page up by about 18 points, into that edge, when a field gets the cursor and no keyboard comes, and leaves it there: `lib/edition/keyboard.ts` puts it back. No browser under test shows any of this. It was seen by adding pages to the Home Screen of the simulator on GitHub's Macs, with an XCUITest that takes the pictures.
- **What lies on a border of a box that clips (WebKitGTK 2.52.6; Safari has no `overflow-clip-margin`)**. It is cut off: the dots and the ink of the double rule lay on its border, and were never to be seen in Safari, where Chromium and Firefox showed them. Lines that something runs along are drawn as a background.
- **A field that leaves the page with the cursor in it (WebKitGTK 2.52.6)** is told of by no `blur` and no `focusout`, which Chromium sends. And `:has()` with `:empty` in it is not looked at again there when the text comes: a data attribute says it.
- **WebKit on Linux without Playwright's build**: Debian's `webkit2gtk-driver` (WebKitGTK 2.52) can be driven over WebDriver, and draws text, layers and movements as Safari does. It found the two above.
- **A new service worker and a page loaded again (WebKit of Playwright 1.66.1, hosted runners)**. A page that called `location.reload()` on `controllerchange`, while the new worker was still "activating", sometimes stayed as it was for more than twenty seconds, with the state at "activating" and the old caches gone. Whether `clients.claim()` was waited for made no difference. So the page waits for "activated" first, three seconds at most (`lib/edition/new-edition.ts`). Why WebKit does it was not found.
- **A page loaded with no network (Firefox of Playwright 1.66.1)**. It is never told that the network is back. A worker it made sees it. So a page's word that there is no network stands for three seconds against what the sync worker sees itself, and no longer (`workers/sync.worker.ts`). And in any browser the word that it is back can come while a worker is still starting, and is lost: when the page hears of a signal, a sync worker that began without one is replaced by another (`lib/client/journal.ts`).
- **Routing and no network (Firefox of Playwright 1.66.1)**. Once a test routes any request, a page opened with the network off is refused (`NS_ERROR_OFFLINE`) before its service worker is asked. Without a route it is opened from the worker.
- **A worker's script cut off (Chromium of Playwright 1.66.1)**. A page left while a worker's script is still being fetched logs the fetch as failed (`net::ERR_ABORTED`), with or without a service worker in between. The tests take a request that was aborted or cancelled for what it is.
- **The Layout Instability API and things that glide (Chrome of Playwright 1.66.1)**. An element that is laid out elsewhere and, in the same task, animated by `transform` from where it was is reported as a layout shift, though nothing jumps on the screen. The invariant lets such an entry through when everything in it is gliding.
- **What the framework's floor is (Next.js 16.4.6)**. A file read at a path made from `process.cwd()` traces the whole project into the standalone output (53 MB becomes 83); a path from an environment variable does not.

## Glossary

- **Thought**: one entry, a few words, with its moment and perhaps its place. On a paper it is a **story**.
- **Paper**: a day's thoughts, laid out. **Lead**: the story at its top.
- **Sheet**: one screen, an element with `data-view` in the stage.
- **The air**: the layer in which copies of sheets move.
- **Blind type**: the shape of words pressed into the paper without ink, shown while they are read.
- **Slip**: the box at the foot of the page in which Feed says something by itself, with something to press.
- **Print**: to keep a thought. **Edition**: a version of the app.
- **Fix**: where the device says it is.
- **Pressroom**: `/design/press`, every movement and piece by itself.
