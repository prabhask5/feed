# Feed: architecture

Feed is a self-hosted, single-owner journal of passing thoughts, kept for a lifetime: each thought a few words or a sketch, stamped with its moment and place, and the whole life of them one endless hand-made sketchbook. Two constraints outrank everything: it must be **fast and smooth always** (opening to a blinking cursor, writing and scrolling through decades never wait on the network or drop a frame), and it must look like **a cherished paper sketchbook**, not an app with a paper skin.

**This document describes what is built.** Feed is being built in milestones ([`docs/milestones.md`](docs/milestones.md)); the full design, including everything not built yet, is the specification in [`docs/spec/`](docs/spec/README.md). Today that is the workspace, the art toolkit and the chosen look as a design system, the deterministic seed archives, the feed itself running on an invented archive (smooth on forty years and 200,000 thoughts), the installable app shell with its service worker, the performance harness and the visual baselines, the container image, and the tests that hold all of it. There is no journal yet: nothing is stored, and there is no sign-in.

The rules for changing the code are in [CLAUDE.md](CLAUDE.md); the commands in [docs/development.md](docs/development.md).

## Contents

- [The system at a glance](#the-system-at-a-glance)
- [Workspace](#workspace)
- [The art toolkit](#the-art-toolkit)
- [Baked art](#baked-art)
- [The look](#the-look)
- [The feed](#the-feed)
- [The app shell](#the-app-shell)
- [The database](#the-database)
- [Setup, sign-in and the API](#setup-sign-in-and-the-api)
- [The on-device store and sync](#the-on-device-store-and-sync)
- [Seed archives and the demo](#seed-archives-and-the-demo)
- [The web app today](#the-web-app-today)
- [Configuration](#configuration)
- [Performance budgets](#performance-budgets)
- [Infrastructure and deployment](#infrastructure-and-deployment)
- [Testing and CI](#testing-and-ci)
- [Repository hygiene](#repository-hygiene)
- [Decisions](#decisions)
- [What comes next](#what-comes-next)
- [Glossary](#glossary)

## The system at a glance

```
 browser (phone, installed or not, or desktop)  the container (one Next.js standalone server)
 ┌───────────────────────────────┐  HTTPS     ┌──────────────────────────────────────────┐
 │ static shell pages            │ ─────────▶ │ /             placeholder home            │
 │ /demo: the feed, a few rows   │            │ /demo         the feed on the demo archive│
 │   in the page at a time       │            │ /design/...   screens still to be built   │
 │ feed worker: rows and heights │            │ /api/v1/health liveness for Docker,       │
 │ service worker: shells, code, │            │               Dokploy and a monitor       │
 │   fonts and paper, offline    │            │ /data         volume (config, secret)     │
 └───────────────────────────────┘            └──────────────────────────────────────────┘
```

The design that the spec describes adds the owner's own Supabase (Postgres, auth, Realtime) behind the server, an IndexedDB mirror and outbox on the device, a sketch engine, and server jobs; none of those run yet.

**Tech stack:** TypeScript (strict), pnpm workspaces and Turborepo, Next.js (App Router, standalone output) with React, Node 24 in the image, Vitest, Playwright (Chromium, WebKit, Firefox), axe for accessibility, WebP for baked art, `woff2` fonts subset by a script.

## Workspace

Internal packages export TypeScript source and are compiled by Next; there is no per-package build.

| Path                 | What it is today                                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/web`           | The Next.js app: the home page, the feed at `/demo`, the `/design` surface, the health endpoint; its workers (`workers/`) and service worker (`sw/`), bundled by esbuild |
| `packages/paper`     | The art toolkit: strokes, fills, paper and ink textures, lettering, stamps, ornaments, sky, maps, charts                                                                 |
| `packages/shared`    | Pure logic: the seeded random generator, the seed archives, time, the thought model, configuration, health                                                               |
| `packages/ui-tokens` | `tokens.json` and the CSS variables generated from it: paper and inks by day and by night, type, motion                                                                  |
| `packages/db`        | The SQL migrations (`migrations/*.sql`), embedded in a module by `pnpm db:bundle`, and the runner that applies them under an advisory lock                               |
| `packages/local`     | The on-device store: IndexedDB schema and its upgrades, writes with the outbox, the sync engine, the transport to Supabase                                               |
| `packages/ink`       | The drawing engine for sketches: the stroke model, its encoding, and stroke outlines                                                                                     |
| `dev/supabase`       | A small Supabase-compatible stack for tests and local development                                                                                                        |
| `scripts/`           | `bake.ts`, `fonts.ts`, `metrics.ts`, `coast.ts`, `check-budgets.mjs`, `perf-table.mjs`, `check-hygiene.sh`, `check-links.mjs`, the configuration doc generator           |
| `tests/`             | Every test                                                                                                                                                               |

## The art toolkit

`packages/paper` is how every picture in the app is made, so all of them share one hand. **Every function is pure and seeded**: the same input and seed always give the same output, so art is stable between visits and can be cached forever.

**Randomness** comes from `packages/shared/src/rng.ts`: `mix(...parts)` hashes whole numbers into one 32-bit seed (a MurmurHash3-style finaliser), and `rng(seed)` is a small, fast generator with `next`, `int`, `pick` and `chance`. A thought's decoration is seeded from the hash of its id, so it always wears the same doodle and stamp.

**The sketchy stroke** (`stroke.ts`) turns clean geometry into SVG path data that looks drawn by hand. A _tool_ is four numbers:

| Tool   | Roughness | Bowing | Passes | Overshoot |
| ------ | --------- | ------ | ------ | --------- |
| pencil | 1.1       | 0.012  | 2      | 1.6       |
| ink    | 0.6       | 0.008  | 1      | 0.6       |
| marker | 0.9       | 0.010  | 1      | 0         |
| chalk  | 1.8       | 0.016  | 3      | 2.2       |

Each segment is drawn once per pass as a cubic Bézier from a point a little before the start to a point a little past the end (the overshoot), each end strayed by the roughness, and bowed sideways in proportion to its length. Short lines stray less than long ones (`roughness × min(1, 0.35 + length / 60)`), as a hand draws short marks more surely. On top of that: `line`, `polyline` (each straight segment drawn on its own, as a hand draws corners), `rect`, `curve`, `ellipse` (one motion that starts anywhere and runs past where it began instead of closing exactly), `arc`, and `brush`: a pressure stroke, built as a filled outline that is thin where the tool lands and lifts.

**Fills** (`fills.ts`): hatching, cross-hatching, scribble and stipple. Each computes the spans of parallel lines inside a polygon **by arithmetic**, so the result needs no clip path when drawn, which keeps it cheap to paint.

**Lettering** (`lettering.ts`): the large numerals of a year are pen movements per digit, drawn with pressure, so 2027 and 2072 are made by the same hand and still differ.

**The rest**: stamps (rectangles, postmarks, tickets) inked unevenly, more than 60 margin ornaments, scraps and attachments, sky sketches (the moon in its phase, weather glyphs), sketched coastlines for maps (`coast.ts` turns Natural Earth data into pencil lines), and chart primitives drawn as hatched columns and ink strokes. The `/design` specimen page shows every primitive by day and by night.

## Baked art

Anything made of pixels is **computed at build time, never in the browser**. `paper.ts` produces seamless paper stocks (each tile's right edge meets its left and its bottom meets its top; 240 CSS pixels square, at 1× and 2×) from tileable smooth noise plus soft fibre strokes, and the ink textures: the uneven ink of a rubber stamp, graphite grain, a highlighter swipe, watercolour washes.

`pnpm bake` (`scripts/bake.ts`) writes them as WebP into `apps/web/public/art/` with a manifest holding **two hashes per file**: the hash of the generated pixels (identical on every machine) and the hash of the encoded file. `pnpm bake:check` regenerates the pixels and compares both, so neither the toolkit nor a committed file can change without the other. It deliberately does not re-encode and compare bytes, because an image encoder may produce different bytes on different processors.

The rule behind this (spec 03, "Keeping the art fast"): anything visible during scroll or typing may use only baked tiles, SVG path data memoized by seed, `transform` and `opacity` animation, and baked masks; live SVG filters, blur over moving content and per-frame drawing are not allowed.

## The look

Chosen by the owner from three working directions on the demo archive (spec 03): **an artist's sketchbook**. Heavy, toothy off-white watercolour paper; charcoal and graphite; loose watercolour washes as accents; gestural hand lettering; calm, legible text inside it.

- A **thought** is written straight onto the page: a short charcoal mark in the margin, its stamp beneath the text, and, one thought in three by the hash of its id, a charcoal doodle beside it.
- A **day** opens with its date in the hand face over a watercolour wash (one of five colours, by the hash of the date), that night's moon, a charcoal rule, and the postmark of the day's main place.
- **Year numerals** are drawn with a broad, loose pen. **Controls** are charcoal: hand-drawn circles for keys, an inked frame for the Stamp button, a red-pencil focus ring.
- **Night** is a black-paper sketchbook (white gel pen, chalky pastels, silver stamps), not grey-on-dark UI; every baked asset has a night value.
- **Type**: Fraunces for reading, Shadows Into Light for the hand, Barlow Condensed for stamps. All self-hosted, subset by `pnpm fonts` to the characters Feed sets, and preloaded.

## The feed

The feed is the whole archive as one page, newest first, and it has to stay smooth however long the archive is. `apps/web/components/feed/` and `apps/web/lib/feed/` are how.

- **Rows.** The feed is a flat list of rows: a heading for each day that has thoughts, a row for each thought, and between days a month's rule, a year's title page or the mark of a quiet gap. They are held as parallel typed arrays (`lib/feed/rows.ts`), so 200,000 thoughts are about two megabytes.
- **A worker measures.** `workers/feed.worker.ts` builds the rows from the day counts and answers at once with rough heights, then sends true heights newest first. A thought's height is arithmetic (`lib/feed/layout.ts`): its text, the page's width, and the widths of the reading face's characters (`lib/feed/metrics.json`, written by `pnpm metrics`). It is within a line of what the browser lays out.
- **Only the rows near the window are in the page** (`use-feed.ts`), inside a spacer. What the browser measures of a drawn row replaces the worker's figure.
- **Nothing on screen moves when a height changes.** The hook notes the row at the top of the window and where it is; after any change it scrolls by however far that row was moved, in the same frame, with the spacer and the rows' place written straight to the page. Rows are whole pixels tall and hold their children's margins inside themselves, because the feed trusts a row's measured height.
- **A feed taller than a browser can lay out.** Browsers lay out nothing taller than about 33 million pixels (Firefox, 17 million), and forty years of thoughts are taller. The spacer is at most 6 million pixels: a window on the feed that is moved along it, with the scroll position moved the other way.
- **Jumps** (the time ruler, the calendar, a pinned note) draw the rows in the window first and the rows around it a frame later, then put the row jumped to exactly at the top. What is about to scroll into view is drawn while the page is idle.
- **The time ruler** (`scrubber.tsx`) has a tick per year, longer for busier years; it is a slider for the keyboard. **The calendar** (`calendar.tsx`) jumps to a date or the nearest day with thoughts.

Today the feed reads the demo archive, generated in the browser; the on-device store replaces that source later.

## The app shell

- **Tokens** (`packages/ui-tokens`): every colour of paper and ink by day and by night, the faces and the motion durations, generated into CSS variables. Night follows the system setting; `data-theme` forces either on any element.
- **Installable**: a manifest (`app/manifest.ts`), an icon drawn with the toolkit, and launch images for sixteen iPhone and iPad screens by day and by night, all baked by `pnpm bake`.
- **The service worker** (`apps/web/sw/sw.ts`, built after `next build`) keeps one cache per build: the shell of every page, every file of the build, the fonts, the workers, the icons and the page's paper; the rest of the art follows in the background. A new build waits until the old one's windows have closed. After one visit the app opens with no network.

## The database

Rules live in Postgres. `packages/db/migrations/0001_core.sql` creates every table of spec 04, each with row level security (`user_id = auth.uid()`), prefixed `fd_` so that Feed can share a Supabase project with other apps. Nothing in the app reads or writes them yet.

- **The pull cursor.** Every synced row gets a new `seq` from one sequence on every insert and update, and a device pulls "everything after the seq I have". A transaction that writes a synced table first takes a lock it holds until it commits, so the order of seqs is the order of commits and a pull never misses a row.
- **A thought's page** is `local_date`, generated from the moment it was written and its own time zone. **An edit** is kept: a trigger writes the previous version to `fd_thought_revisions`, which nothing may change. **A hard delete** leaves a tombstone.
- **Shared rules have shared fixtures.** Tags (`fd_tags` and `packages/shared/src/tags.ts`) and the day and hour of a moment in a zone are computed in both SQL and TypeScript; `tests/fixtures/` holds one set of cases that both must agree with.
- Migrations are idempotent and immutable once shipped. The runner applies them at boot; the whole set can also be pasted into a SQL editor.

## Setup, sign-in and the API

Everything here is in `apps/web/lib/server`, and none of it is reached by a page that shows thoughts: those will read the device's own store.

- **Configuration** (`config.ts`, `crypto.ts`, `secret.ts`, `paths.ts`) is one file, `/data/config.json`, encrypted with AES-256-GCM under a key derived from `APP_SECRET` (or a secret generated into `/data/secret`). Environment variables win over it value by value. `stageOf` says how far setup has come: connect, database, passcode, complete.
- **Setup** (`setup.ts`) checks a Supabase connection, runs migrations by whichever way in the instance has (the connection string, pg-meta, or the owner pasting SQL), and creates the hidden owner. `boot.ts`, started from `instrumentation.ts`, applies `RESET_PASSCODE` and migrates at every start.
- **Sign-in** (`auth.ts`, `passcode.ts`, `lockout.ts`). The passcode is an argon2id hash; a correct one signs the hidden owner in to Supabase. The browser gets the refresh token in an httpOnly cookie and asks `/auth/session` for a short-lived access token. The lockout is a file, so a restart does not lift it.
- **Who is calling** (`authenticate`): a bearer token that is either the owner's own session, checked at the auth server on every call, or an API token, looked up by its hash and then acting through a session the server holds. Either way the caller's Supabase client is the owner's, under row level security.
- **The API's shape** is `packages/shared/src/api.ts`: zod schemas and the list of routes, from which `/api/v1/openapi.json` is made. It is the whole of what the app does (spec 22): `lib/server/thoughts.ts` writes by the device's own operations, and `lib/server/reading.ts` answers search, the doorways and the almanac with the shared index and arithmetic, over a copy of the journal filled by `fd_pull_initial` and kept current by `fd_pull`, held only while the API is being asked. `http.ts` wraps every handler: the limit per address, the refusal of another site's request, and the one error envelope.
- **The proxy** (`proxy.ts`) decides which page opens (setup until set up, sign-in without the cookie, the demo always) by looking at nothing but the configuration and the presence of the cookie, and adds the Content-Security-Policy, which names the owner's Supabase. The other headers are in `next.config.ts`.
- **The lock of the app** (`components/auth/lock-gate.tsx`, `lib/client/lock.ts`) wraps the journal's pages (`app/(journal)`). The device decides by itself whether it is locked, from when it was last on screen; a script before the first paint puts the cover on, and the gate then takes the page behind it out of the document. The passcode is checked against the device's own argon2id verifier in `workers/lock.worker.ts`; a passkey opens it too. The pad's code is fetched only when there is a lock to show.
- **Screens**: `/setup` and `/signin` (`components/auth`). The passcode pad is one component, shared with the lock of the design. The service worker does not keep these two pages: they are done with the server.

## The on-device store and sync

The device is the first home of a thought (`packages/local`). The journal's page reads and writes IndexedDB and nothing else; a worker does the talking.

- **The store** (`store.ts`, `schema.ts`, `idb.ts`). A thought is the server's row, column for column. A write puts the row and its operation into the outbox in one transaction and is saved when that commits. The schema is a list of upgrades, one per version, never edited once shipped.
- **The engine** (`sync.ts`) sends the outbox in order, a hundred at a time, and pulls: a first sync from the newest thought back, then by `seq`. A page of a pull is written with its cursor in one transaction. No network: it waits a second, doubling to five minutes. Signed out: the outbox is kept. Refused: the operation goes to the dead letters with the reason.
- **The server's side** is three functions in Postgres (migration 0002): `fd_apply_ops` applies each operation exactly once, `fd_pull` and `fd_pull_initial` hand out rows. The device calls them over PostgREST with the owner's token (`supabase.ts`), and listens on Supabase Realtime only to know when to pull.
- **One sender.** Every tab starts `workers/sync.worker.ts`; the one holding the `feed-sync` lock runs the engine. Tabs tell it when there may be something to do, and the store tells every tab which thoughts changed.
- **The page** (`components/journal/home.tsx`, `lib/client/journal.ts`) is the composer and, under it, the feed on the device's thoughts: the same virtualized feed as the demo's, whose worker reads the store instead of the generator. The feed is its own chunk, so the cursor does not wait for the art toolkit. When the journal changes the worker builds the rows again (only the days touched, when it knows which) and the page adopts them without moving what is on screen; a change that would move it waits in a note until asked for. The page reads a day's thoughts a few rows at a time, by their place in the day.
- **The composer** (`components/feed/composer.tsx`, `components/journal/when.tsx`, `lib/client/draft.ts`) is in the page as the server sends it, with the cursor in it. What is typed is kept as a draft in the store a moment after each key and at once when the app is put away; the height it took is kept where a script can read it before the first paint, so the draft comes back into room that is already there. A stamp saves the thought and removes the draft in one transaction. The "now" chip gives a thought another moment.
- **A thought on its own** (`components/journal/thought-sheet.tsx`, `trash.tsx`) is a sheet over the feed whose address is `/t/:id`; the route for that address renders the journal's page, which reads the id on the device. From it a thought is edited, pinned, copied and thrown away; its earlier versions are fetched from the server when looked at, kept, and shown as a word-by-word difference (`packages/shared/src/diff.ts`). The trash takes thoughts back or deletes them for good (`thought.purge`), and the server empties it of what is thirty days old (`lib/server/jobs.ts` calling `fd_purge`). The feed remembers where it was for an hour.
- **Answering** (spec 13): a reply is a thought with `reply_to`. `lib/client/answers.ts` keeps, for the page, the one line that says what a thought answers; the composer shows it in place of its hint, the feed above the answer, the sheet as a thread.
- **The prompt deck** (spec 13): the built-in cards are text in `packages/shared/src/prompts.ts` and rows by migration 0007 (a test holds the two together); `lib/client/prompts.ts` reads the deck on the page, after it has loaded, and the composer shows a card in place of its hint.
- **Export and import** (spec 15): `workers/archive.worker.ts` does both. An export reads the device two thousand thoughts at a time (`Store.livePage`), writes each as a line of JSON into pieces of about a megabyte and each day as a Markdown page, and hands back one zip made by `packages/shared/src/archive/zip.ts`. An import reads the chosen files with the readers of `packages/shared/src/archive/import.ts`, answers a preview, and on the owner's word brings them in with `bringIn` (`packages/local/src/bring.ts`): one IndexedDB transaction for every five hundred thoughts, each with its outbox entries. `bringIn` is not a method of `Store`, so that the journal page, which is 0.6 KB under its budget, does not carry it.
- **The API's writes are operations** (spec 15): `PATCH` and `DELETE /thoughts/:id`, `PATCH /places/:id` and `POST /import` send the same operations a device sends (`fd_apply_ops`, as the caller), so there is one set of rules for an edit, the trash and a place's name, and they are the database's. `GET /export` and `POST /import` (`lib/server/archive.ts`) use the files and readers of `packages/shared/src/archive/` that the app's own export and import use.
- **The printable year** (spec 15, `components/journal/print-year.tsx`): blocks are measured in slices of sixty in a hidden page-wide box, pages are packed from the heights (`pack`), the index is made from the pages and measured and packed the same way, and the pages are added to the document eight to a frame. The styles are in `globals.css` in millimetres and points, outside the sketchbook's own, because the book is for paper.
- **Nudges** (spec 13): `packages/shared/src/nudge.ts` decides whether one is due (pure, by the clock it is given); `lib/server/push.ts` signs the VAPID token with `node:crypto` and sends an empty push; `jobs.ts` looks every minute. No web-push library: with no payload there is nothing to encrypt, and the token is forty lines. The words of the notification are in the service worker (`sw/sw.ts`).
- **Meaning** (spec 14), the server's half: `lib/server/meaning/embed.ts` runs the model (ONNX Runtime, one text at a time, mean-pooled and normalized); `job.ts` is the job's rules with the model, the database and the clock handed to it; `index.ts` holds the one loaded model, lets it go after ten minutes unused, and answers the app's questions. The model's folder comes from the environment only (`FEED_MODEL_DIR`, or the image's own `FEED_IMAGE_MODEL_DIR`): a path in the code, whole or worked out from the server's folder, made Next trace the whole project into the standalone output (30 MB more).
- **Meaning on the device** (spec 14): echoes and ideas are questions to the server (`lib/client/meaning.ts`). The constellation is the device's own: `workers/constellation.worker.ts` keeps the sheet (`GET /meaning/map`, in the local store under `map:`), finds and names its gatherings (`packages/shared/src/constellation.ts`) and draws every picture into an `OffscreenCanvas`, handing the page a bitmap; `components/journal/constellation.tsx` shows it through a `bitmaprenderer` and, between pictures, moves it by a transform. The page asks for one picture at a time and always for the latest view. Themes over time (`themes.tsx`) are the same worker's counts.
- **Settings** is one sheet (`components/journal/settings.tsx`) whose sections are each loaded when it opens: place and weather, prompt cards, then `security.tsx` (theme, lock, passcode, devices), `nudges.tsx`, `meaning.tsx`, `archive.tsx`, `tokens.tsx`. What a section asks of the server it asks as the owner through `lib/client/owner.ts`. The theme is set on `<html>` by `lib/client/theme.ts`, and by a script in the root layout before the first paint.
- **The almanac** (`packages/shared/src/almanac.ts`): a year's figures from its thoughts, a life's from its years; plain SQL in `tests/db/almanac.test.ts` holds it to the database. `packages/local/src/almanac.ts` keeps each year's figures on the device and works out again only the years that changed; `workers/almanac.worker.ts` counts, and `components/journal/almanac.tsx` draws the life and a year's book, each chart with a table beside it.
- **Search** (`packages/shared/src/search/`): `fold.ts` makes words of a text (the SQL function `fd_tokens` is its twin), `query.ts` reads the query language, `match.ts` says the plain way whether a thought answers and what to mark, and `index.ts` is the incremental index that must answer as `match.ts` does; property tests hold it to that. On the device, `packages/local/src/search.ts` keeps the index in the store beside the thoughts and learns only what changed (each row written carries a growing `changed` number); `workers/search.worker.ts` holds it in memory and answers `/search` at every keystroke. The doorways (`components/journal/explore.tsx`, one page, the door in the address) read thoughts from the store and counts from the same worker.
- **Places and the sky** (`packages/shared/src/geo.ts`, `sky.ts`). A spot is named on the device from a packed list of the world's towns (`apps/web/public/geo/places.bin`, 2.4 MB, made by `scripts/places.ts` from GeoNames): towns are sorted into one-degree cells, and a lookup reads only the cells a 25 km circle can reach. Sunrise, sunset and the season are arithmetic on the date and the coordinates. Nothing here uses the network. On the journal's page, `lib/client/where.ts` (fetched after load) asks the browser for a fix only when the owner has switched place on from this device, names it in `workers/places.worker.ts`, and hands it to the store at the stamp; `lib/client/place-names.ts` holds the names of the owner's places for the stamps. The store decides which place a fix is at (within 150 m of one it knows, or a new one) inside the thought's own transaction.
- **What the server asks of others** (`lib/server/outside.ts`): place refinement and weather, written against the few rows they need (`RefineDb`, `WeatherDb`) and a `Net` (fetch, wait, clock), so that unit tests play both the database and the outside world. `jobs.ts` gives them the real ones: the service-role client and the hourly loop.
- **Sketches** (`packages/ink`). A sketch is strokes of quantized points on a sheet of one of three shapes, written down as a version character and base64 of variable-length integers (a few kilobytes). `perfect-freehand` turns a stroke into an outline whose width follows its pressure; the feed draws the outlines as SVG in the five ink tokens. A drawing syncs as its own operation before its thought; a device that did not draw it fetches its strokes when it is looked at, reads them in `workers/ink.worker.ts`, and keeps them. The pad (`components/journal/sketch-pad.tsx`, a chunk of its own) keeps two canvases: finished strokes are filled once, the stroke in hand is drawn again each frame from coalesced and predicted pointer events. What a pointer may do (`input.ts`), the history (`history.ts`), the erasers (`erase.ts`) and the timing of a replay (`replay.ts`) are pure and live in the package; the component only listens and draws.
- **Tests without a database** run the engine against `tests/support/fake-server.ts`, a server in memory that keeps the real one's rules and fails as a network does; the SQL tests hold the real functions to the same rules.

## Seed archives and the demo

`packages/shared/src/seed/` generates invented archives from a seed and a last day: `small` (2 years), `demo` (10 years, about 12,000 thoughts, written to read like a real person's decade) for the demo and the design, and `large` (40 years, 200,000 thoughts) for performance. Text comes from an invented corpus and templated variety, never from real people's writing. The invented life is lived in three homes in turn (Portland, Edinburgh, Kyoto) with trips elsewhere, so archives cross time zones and clock changes.

**An archive is a pure function of its specification, and so is each day**: `generateDay(spec, date)` returns one page without building the rest. That is what lets the browser open a ten-year archive without a long task: The feed asks for a day when its rows come near the window, and the design screens that need the whole archive (`apps/web/lib/demo/archive.ts`) read it a month or two per task, so the main thread is never held and the whole archive is never kept. One thought in twenty carries a sketch, composed by the toolkit from its id. `tests/support/seed.ts` is the command line (`pnpm dev:seed`).

## The web app today

- `/` is the journal, behind setup, sign-in and the lock: the composer and the newest thoughts on the device. `/demo` is the feed on the demo archive: the composer with the cursor in it, the pinned strip, days, months, quiet gaps and year title pages, the time ruler and the calendar. `/demo?archive=large` runs it on forty years and 200,000 thoughts.
- `/design/[screen]`: the screens that are still drawings of what is to be built (a sketch in progress, search results, the places map, a year book, the lock screen, the type), on the demo archive, and at `/design` the specimen of every toolkit primitive.
- `/api/v1/health` answers `{ status, mode, checks }`: `ok` when every check passes, `degraded` when any fails, so an uptime monitor can watch for the word. `mode` is `demo` when the instance serves only the demo.
- **Demo-only mode** (`FEED_DEMO_ONLY=true`) sends every page of the journal to the demo (the design screens stay: they run on the same invented archive). It is what preview deployments run, so a preview can never touch a real journal. The value is read through a computed key at run time, so the build can't inline it.

## Configuration

`packages/shared/src/configuration.ts` is **the one list** of every environment variable the server reads, with what each does and what happens when it is unset. `docs/configuration.md` is generated from it (`pnpm docs:config`; CI fails when the committed file differs), and `.env.example` and the compose file are checked against it by a unit test. No variable is required: the image starts with none.

## Performance budgets

`budgets.json` holds every budget of spec 17, and they are law: never raised to make a change pass.

- **Bundles** (checked by `pnpm budgets` after a build): initial JavaScript ≤ 150 KB on `/` and ≤ 190 KB elsewhere, critical CSS and fonts ≤ 90 KB, baked art ≤ 600 KB; code that must load later (the Supabase client, zod) may not appear in initial JavaScript at all, which the checker finds by strings only that code contains.
- **Timing, frames and memory** (checked by `tests/perf` on the 200,000-thought archive, and printed against the budgets by `pnpm perf`): time to cursor ≤ 400 ms on a first visit and on a launch from the device, with the processor slowed 4×; in a ten-second fling, frames p95 ≤ 8.3 ms and never over 16.7 ms, no blank frame, no long task, no layout shift; heap ≤ 150 MB after ten years of scrolling. Frames are timed with the frame rate uncapped, so the time between two is what a frame cost.

## Infrastructure and deployment

**The image** (`Dockerfile`): the JavaScript is the same for every architecture, so it is built once on the build machine (`--platform=$BUILDPLATFORM`), and only the runtime stage is made per architecture. Two targets: `lite`, and `full` (the default), which will add the on-device embedding model; today they are the same. The runtime is `node:24-bookworm-slim`, runs as `node`, exposes 3000, keeps its state in a `/data` volume, and has a `HEALTHCHECK` on the health endpoint. Images are built for `amd64` and `arm64`.

**Running it**: `docker compose up --build`, or any host with a volume at `/data` and HTTPS in front of port 3000. Serverless platforms are not supported, because the configuration lives on disk and background jobs run in the server. The owner runs it on Dokploy, with previews in demo-only mode (spec 18).

## Testing and CI

All tests are in `tests/`.

| Layer       | Where                                                  | What it proves                                                                                                                                                                                                                                                                   |
| ----------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit        | `tests/unit/*.test.ts` (Vitest)                        | The toolkit is deterministic and shaped right; the bake reproduces; seeds are deterministic; tokens and their CSS agree and every ink can be read on its paper; the feed's rows and heights; the manifest and launch images; configuration; health; hygiene rules; the art rules |
| Build       | `tests/build/*.test.ts`                                | Assertions over the build output (static shells)                                                                                                                                                                                                                                 |
| Database    | `tests/db/*.test.ts` (Vitest, against the local stack) | Migrations are idempotent; row level security; the pull cursor under concurrent writers; revisions; parity with TypeScript                                                                                                                                                       |
| End to end  | `tests/e2e/*.spec.ts` (Playwright)                     | The feed, the app shell (installable, open offline), the design screens, demo-only mode and health, in five projects: WebKit iPhone and iPad, Chromium phone and desktop, Firefox                                                                                                |
| Invariants  | `tests/e2e/support/invariants.ts`                      | After **every** e2e test: no console errors, no third-party requests, no accessibility violations (axe), and in Chromium no long task and no layout shift; a meta-test proves a bad page fails each                                                                              |
| Performance | `tests/perf/*.spec.ts`                                 | Time to cursor, frames, blank frames, long tasks, layout shift and memory against `budgets.json`, on the large archive                                                                                                                                                           |
| Visual      | `tests/visual/*.spec.ts`                               | Every screen by day and by night, on a phone (WebKit) and a desktop (Chromium), against the baselines in `tests/visual/baselines/` (drawn on Linux, by CI)                                                                                                                       |
| Offline     | `tests/layers.config.ts` project                       | Arrives with the on-device store (the stage runs and passes with no tests until then)                                                                                                                                                                                            |
| Image       | `tests/image/smoke.sh`                                 | Each image, for each architecture, runs as non-root, passes its own health check, serves health, keeps `/data` across a restart, and in demo-only mode sends every page to the demo                                                                                              |

**CI** is the shared pipeline ([prabhask5/standards](https://github.com/prabhask5/standards)) with the stages in `tests/ci.toml`: `static`, `unit`, `db`, `build` (with the build archive the browser stages download), `e2e` (one job per Playwright project, read from the config), `layers` (visual, perf, offline), and `images` (both targets × both architectures, under QEMU for arm64). Every test file must be covered by a stage; Playwright retries a failed test once and reports it as flaky; `ci / required` gates merges into `main`, which takes squash-merged pull requests only.

## Repository hygiene

`scripts/check-hygiene.sh` runs in CI and before a push. It fails on files outside the expected top-level paths, editor and merge leftovers, large or binary files (other than baked art, fonts and screenshots), debug output, to-do markers other than `TODO(M<n>)` (which that milestone removes), commented-out code, skipped tests without a reason, actions not pinned by commit (the shared pipeline is followed at `main` by design), personal data, and tests outside `tests/`. With `--release` it also requires the build-only documents (`docs/milestones.md`, `docs/agent-workflow.md`, `.claude/`) to be gone and every acceptance box in the spec ticked. Its own fixture tests break each rule once.

## Decisions

The full list, with the reasons, is in CLAUDE.md §4 and the spec. The ones that shape what exists today:

- **Art is cooked, not simmered**: everything procedural is computed once, at build time into baked files or at first use memoized by seed, because art that costs a frame is a bug in the art.
- **One toolkit, written here**, so every illustration shares one hand and can be re-rendered for night; no stock illustration packs and no generated raster art.
- **Deterministic everything**: seeded art and per-day seed archives make tests, visual baselines and the demo reproducible, and make a ten-year demo cheap to open.
- **The look was chosen from working screens measured against the budgets**, so the choice was between looks that are all fast.

## What comes next

The milestones, in order (details in [`docs/milestones.md`](docs/milestones.md)): capture and the feed on real data, sketching, place, weather and sky, search, the almanac, sparks and meaning; then a performance pass on a real iPhone and the release. This document gains a section for each as it ships.

## Glossary

- **Thought**: one entry, a few words or a sketch, stamped with its moment and place.
- **Stamp**: the inked date, time and place under a thought.
- **Stock**: a kind of paper (watercolour, dot grid, kraft, black, …), baked as a seamless tile.
- **Tool**: the roughness, bowing, passes and overshoot of a drawn stroke.
- **Bake**: generating pixel art at build time into committed files.
- **Row**: one line of the feed's list: a day's heading, a thought, a month's rule, a quiet gap or a year's title page.
- **Spacer**: the empty element as tall as the feed (or as tall as a browser allows) that the rows in the page are placed in.
- **Seed archive**: an invented journal generated from a seed (`small`, `demo`, `large`).
- **Demo-only mode**: an instance that serves nothing but the demo archive.
