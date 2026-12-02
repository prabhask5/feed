# Feed

Context for anyone, person or AI, who works on this code. What Feed does for its owner is in `README.md`; how it must behave is in `docs/spec/`; this file is the architecture, the rules, and the reasons that are not visible in the code. [`ARCHITECTURE.md`](ARCHITECTURE.md) explains in depth how what is built so far works, and grows with each milestone; [`docs/development.md`](docs/development.md) has the commands that exist today. When the code and a document disagree, fix one of them in the same change.

## 1. What it is

A self-hosted, single-owner journal of passing thoughts, kept for a lifetime. Each thought is a few words or a quick sketch, stamped with the moment and place it was written, and the whole life of them is one endless hand-made sketchbook you scroll through, search, and read back. One Docker container (Next.js) on top of the owner's own Supabase. Surfaces: the web app, and the same app installed as a PWA on iPhone, which is the primary experience and works fully offline. No accounts: one owner, one passcode.

The pillars, used to break ties. They are ordered; when two conflict, the higher one wins.

1. **Fast and smooth, always.** Opening the app to a blinking cursor, writing, saving, and scrolling through decades never wait on the network and never drop a frame. Art that costs a frame is a bug in the art. Every effect has a budget in `budgets.json`, and CI enforces it (spec 17).
2. **A hand-made object.** Every screen should look and feel like a cherished paper sketchbook: real paper, graphite and ink, hand lettering, stamps, tape, margin doodles. It is never a generic app with a paper skin. The art is the product, and it is held to the approved design by visual baselines (spec 03).
3. **Never lose a thought.** A thought is durable on the device the moment it is saved, offline or not, and reaches the server exactly once. Nothing is ever silently dropped, overwritten or rewritten (spec 06).
4. **Built for fifty years.** It must feel the same with 200,000 thoughts as with 20. Data is plain, exportable, and readable without this app (spec 15).
5. **Private.** One owner. Thought text never leaves the owner's server and Supabase, and no language model ever reads it. The few features that contact a third party send only coordinates or a generic notification, and are off until the owner switches them on (spec 05).

Out of scope: language-model features of any kind (summaries, chat with the journal, generated text), more than one user, sharing or social features, comments by others, photos and other attachments (sketches are the only non-text content), end-to-end encryption, a native iOS app, Vercel-style serverless hosting.

## 2. Architecture

pnpm workspaces + Turborepo, the same shape as the owner's Stellar Planner. Internal packages export TypeScript source and are transpiled by Next; there is no per-package build.

| Path                 | What it is                                                                                                                                                                              | Spec          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `apps/web`           | Next.js App Router app: every screen, the service worker, setup wizard, `/api/v1`, server jobs (`lib/server` is the server's half: config, sign-in, the API's wrapper)                  | 02, 05, 07–16 |
| `packages/shared`    | Pure logic for both server and client: dates and time zones, the thought model, zod schemas, search tokenizer, stats, OpenAPI                                                           | 04, 11, 12    |
| `packages/db`        | SQL migrations, the embedded migration bundle and runner, generated table types                                                                                                         | 04            |
| `packages/local`     | The on-device store: IndexedDB schema, outbox, sync engine, local search index                                                                                                          | 06, 11        |
| `packages/paper`     | The art toolkit: paper and texture generation, the sketchy-stroke engine, hatching, lettering helpers, stamps, ornaments; pure functions that output SVG path data or baked image tiles | 03            |
| `packages/ink`       | The drawing engine for sketches: input, stroke model, rendering, encoding, replay                                                                                                       | 09            |
| `packages/ui-tokens` | `tokens.json` → CSS variables                                                                                                                                                           | 03            |
| `dev/`               | Local Supabase stack                                                                                                                                                                    | 19            |
| `tests/`             | Every test                                                                                                                                                                              | 19            |
| `scripts/`           | `check-budgets.mjs`, `check-hygiene.sh`, `check-links.mjs`, the asset bakers                                                                                                            | 17, 21        |

### Data flow

- **The device is the first home of a thought.** The app reads and writes the local store (`packages/local`, IndexedDB) and nothing else. Every screen, search and statistic is computed from the local store, so it all works offline and costs no network round trip. The server holds the source of truth, and the local store is a full mirror of it (thought text and metadata; sketch stroke data on demand, with an offline cache).
- **Outbox.** A write goes into the local store and into an ordered outbox in the same IndexedDB transaction, then the sync engine sends it. Thought ids are client-made UUIDv7, so a create is insert-or-ignore and a replay is harmless. Edits carry the revision they were made on; the server keeps every revision (spec 06).
- **Pull.** Delta sync by a server-assigned monotonically increasing `seq` (not timestamps, which clocks can bend), plus Supabase Realtime while the app is open. A first sync of a large archive streams in pages and the feed is usable from the first page.
- **Rules live in Postgres.** Constraints, triggers and RPC functions decide; objects are prefixed `fd_` in `public` (the Supabase project may host other apps, e.g. Stellar's `sp_` tables), and every table has RLS `user_id = auth.uid()`.
- **`/api/v1`** is a thin REST facade for integrations (the iOS Shortcut, imports, export). It forwards the caller's bearer token so RLS applies.
- **Auth** is Stellar's model: a setup wizard creates one hidden Supabase user, `POST /api/v1/auth/passcode` checks the passcode (argon2id) and signs that user in; the refresh token lives in an httpOnly cookie, the access token in memory. On the device a lock screen guards an installed app that is offline (spec 05).
- **Server jobs** (one loop started from `instrumentation.ts`): migrations at boot, place and weather backfill, optional meaning embeddings, the daily nudge push, trash purge.

## 3. Working on it

```bash
pnpm stack:up            # local Supabase (dev/supabase)
pnpm dev                 # web app on :3000; /setup with the keys in dev/supabase/dev.env
pnpm dev:seed            # a realistic invented archive (spec 19); --years 40 --per-day 6 for a large one
pnpm build && pnpm budgets
pnpm test                # unit
pnpm test:db             # SQL behaviour and parity (needs the stack)
pnpm test:e2e            # Playwright, including visual baselines and performance traces
pnpm bake                # regenerate the baked art, icons and launch images after changing packages/paper
pnpm tokens              # regenerate the CSS variables after changing tokens.json
pnpm perf                # the performance harness, as a table against budgets.json
```

How a change goes:

1. Read the spec section for the behaviour you touch. Decide what the behaviour should be before writing code.
2. Write the test first, in `tests/`. Then make it pass.
3. Run the quick checks before pushing (`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`); CI runs the rest.
4. Update `README.md` for what the owner can see, the spec for behaviour, and this file for what the next developer must know. One focused pull request, squash-merged when the `ci / required` check is green.

Rules:

- **Nothing the owner touches waits on the network.** Screens read the local store. A write returns when IndexedDB commits. The only screens allowed a network wait are setup, sign-in and the optional meaning features, and they show it.
- **Art is cooked, not simmered.** Anything procedural (paper grain, sketchy outlines, hatching, ornaments, stamps) is computed once: at build time into baked assets in `apps/web/public/art/`, or at first use and memoized by a stable seed. Nothing artistic is recomputed per frame or per scroll, and no SVG filter (`feTurbulence`, `feDisplacementMap`) runs live in a scrolling view. Spec 03 lists the techniques allowed in each context.
- **Animate only `transform` and `opacity`** in anything that can run during scroll or typing. Larger effects run once, are interruptible, and stop for `prefers-reduced-motion`.
- **The look is fixed by the visual baselines** once approved (spec 03). Changing them is a design change, called out in the pull request with before and after images, and needs the owner's approval.
- **The main thread is never held.** Anything that formats or computes per thought is cached or moved to a worker; an `Intl.DateTimeFormat` is built once per time zone, never per row (building one costs about a millisecond, and twenty of them made a long task).
- **Nothing moves after it is painted.** Content that arrives later (a scan of the archive, a restored draft) goes into room that was kept for it, or arrives in one piece below what is already there. A placeholder that grows is a layout shift.
- **A box with `content-visibility` paints nothing outside itself.** Whatever hangs off a day (its postmark) gets room inside the day's own box.
- **A row of the feed measures all of itself.** Whole pixels, and no margin of a child leaking out of it (`display: flow-root`, padding instead of margins). The feed trusts a row's measured height; a row that takes more room than it measures makes everything jump when it leaves the page.
- **What moves is moved by `transform`**, including things that only follow the scroll (the ruler's thumb). Text that changes in place counts as moving; give it a new element (`key`) instead.
- **Budgets are law.** `budgets.json` holds bundle sizes, time to cursor, scroll frame times, search latency and memory at 200,000 thoughts (spec 17). Never raise a budget to pass; make the code fit or explain in the pull request why the budget was wrong, for the owner to approve.
- **Migrations are immutable and idempotent.** Never edit a migration that has shipped; add a new numbered one written so it can re-run, then regenerate the bundle.
- **TS ↔ SQL parity.** Anything computed in both places (day boundaries in the thought's own time zone, statistics, search tokenization) shares fixtures, and parity tests hold them together.
- **Never weaken a test** to make it pass without saying why in the pull request. A flaky test is a bug until shown otherwise.
- **What an outside program does is checked against that program** (Supabase, iOS Safari, WebKit, Dokploy, Nominatim, Open-Meteo) and written down in §5 with its version. "The tests pass" is a claim about the fakes.
- Never commit secrets or personal data. Fixtures and demo data are invented; examples use `example.com`.
- TypeScript strict, ESLint, Prettier, knip. `scripts/check-hygiene.sh` fails on debug output, to-do markers, stray or large files, committed binaries other than baked art and fonts, skipped tests without a reason, unpinned Actions, and unexpected top-level paths.

## 4. Key decisions

- **Stellar's stack and patterns, not its look.** Next.js on the owner's Supabase, a passcode sign-in, a setup wizard, an IndexedDB outbox, `/data` for encrypted config. The owner already runs and backs up this shape (Dokploy; moi backs up the Supabase database).
- **Local-first with a full mirror**, not a cache of pages. A lifetime of text is small (200,000 thoughts × ~300 bytes ≈ 60 MB at the extreme, far less in practice), and holding all of it makes search, statistics and jump-to-any-date instant and offline.
- **Sketches are vector strokes in Postgres**, not images in object storage. They are small, replayable, sharp at any size, re-colourable for the night theme, and backed up with the database. No Supabase Storage bucket exists.
- **Location is a place name plus coordinates**, resolved first on the device from a bundled city list (offline, private), then optionally refined by the server.
- **The art is procedural, made in this repo**, from one toolkit (`packages/paper`), so every illustration shares one hand and can be re-rendered for the night theme. No stock illustration packs, no generated raster art.
- **Meaning features run on the owner's server** (a small embedding model in the container) and send nothing anywhere. There are no language-model features: a journal this private is not sent to a model provider, at the owner's decision (spec 14).

## 5. Outside programs (versions checked against)

Filled in as behaviour is verified on the real program: iOS Safari / Home Screen web apps (storage persistence and eviction, geolocation prompts, web push, Pencil pressure, keyboard and safe areas), WebKit, Supabase (Postgres, PostgREST, Realtime, pgvector), Nominatim, Open-Meteo, Dokploy, Traefik.

- **Next.js 16.4.6 with React 19.3.1** (Turbopack build). An empty App Router page downloads 131.5 KB of JavaScript (gzip); the webpack build is within 1 KB of that. Starting the runtime on a cold load is one main-thread task of 50 to 60 ms on an Apple-silicon laptop, attributed to the React DOM chunk and finished before `load`. The proxy (`proxy.ts`) runs in the Node runtime and reads `process.env` at request time in the standalone server.
- **Firefox 159, as shipped with Playwright 1.65.1**. A `<section aria-labelledby>` naming itself by a heading inside it, within the feed's list, crashed the page when axe-core read the accessibility tree. Sections are named with `aria-label`. Mobile WebKit in Playwright has no mouse wheel; tests scroll with `window.scrollBy`.
- **WebKit, as shipped with Playwright 1.65.1**. A second `page.goto` within about a second of a page's load, while that page is still busy (a link prefetch, a scan of the archive), can leave the new document at `readyState: "interactive"` for ever: every resource done, `load` never fired. It happens on the plain home page too, and not when a second passes between the two or when requests are routed (which turns the HTTP cache off). Tests give each address its own page. It also happens when the app itself navigates from a busy page (`location.assign` from a doorway to the journal): the journal then never saw `load`, and the feed, which waited for it, never drew. What waits for the page to be at rest now starts after three seconds regardless (`lib/client/rest.ts`). Whether Safari itself ever does this is not known. `ResizeObserver` reports "loop completed with undelivered notifications" as an uncaught error when its callback re-renders through React; the feed writes its height corrections straight to the page instead.
- **Element height.** Chromium and WebKit lay out nothing taller than 33,554,432 px, Firefox about 17.8 million. The feed's spacer is capped at 6 million and moved along the feed.
- **Playwright 1.65.1 screenshots on `ubuntu-26.04`**. Two comparing runs of the same commit on hosted runners match to the pixel. The image written for a missing baseline does not always match a later comparing run (text 1 to 4 % of pixels heavier, in WebKit and Chromium alike), so a baseline is taken from a comparing run's `-actual.png`.
- **Postgres 15.x (the local stack's `postgres:15-bookworm`)**. `timestamptz at time zone text` and a cast to `date` are immutable, so `local_date` can be a generated column; `unaccent()` is not, and is wrapped. A `before ... for each statement` trigger runs before any row is locked, which is why the seq lock is taken there. In a regular expression `\\s` and `\\w` follow the database's locale; the tag rule spells its classes out.
- **Supabase auth (GoTrue v2.198.0), PostgREST v16.6, postgres-meta v0.100.1 (the local stack)**. `auth.admin.signOut(jwt, "global")` ends every session of the token's user; deleting a row of `auth.sessions` ends that one session, and `getUser` refuses its access token from then on. Signing in with a password a second time makes a second session and leaves the first. pg-meta's `POST /pg/query` runs the whole migration set for the service role. The Supabase clients on the server are untyped until the table types are generated.
- **Playwright 1.65.1 cookies and console**. A cookie deleted by an answer to `page.request` (the API client) is deleted in Chromium's and Firefox's browser and stays in WebKit's, so tests sign out from the page (`fetch`). Chromium writes "Failed to load resource" to the console for every 4xx answer, wanted or not; the console invariant lets the API's refusals through. Next's route announcer is a second `role="alert"` on every page.
- **WebAuthn in Chromium (Playwright 1.65.1)**. A page at an IP address cannot make a passkey (the site needs a name; `localhost` will do). CDP's `WebAuthn.addVirtualAuthenticator` gives a page a platform authenticator; WebKit and Firefox have no such thing in Playwright. Not yet checked on a real iPhone: whether an installed web app may make and use a platform passkey with no server, and how long argon2id at 32 MiB takes there (46 ms in Chromium on an Apple-silicon laptop).
- **React 19.3.1 effects**. A passive effect of a component can run after the first input event that reaches a listener added in its layout effect; anything that must be in place before the first keystroke is done in a layout effect.
- **Supabase Realtime v2.174.0 (the local stack)**. A Phoenix channel over a WebSocket at `/realtime/v1/websocket?apikey=…&vsn=1.0.0`; joining `realtime:<any name>` with `config.postgres_changes` and `access_token` in the payload is answered `phx_reply` at once, and `system` "Subscribed to PostgreSQL" two to four seconds later; a change before that is not delivered. Heartbeats go to the topic `phoenix`. PostgREST answers a browser's preflight for any origin and any header.
- **Supabase Realtime v2.174.0 on hosted CI runners**. For a minute or two at a time a joined channel delivered no `postgres_changes` to a second device (three tests in a row, their retries too), then delivered again; in a different browser's job each run, never on the laptop. What the server was doing then has not been found. The device does not depend on it: it pulls every 15 seconds while it listens.
- **Nominatim (nominatim.openstreetmap.org, asked on 2026-12-01)**. `reverse?format=jsonv2&zoom=16&addressdetails=1` answers an `address` object whose parts vary by place: for a street in London `road`, `suburb`, `city`, `state`, `postcode`, `country`; no `neighbourhood`. The job takes the first of `neighbourhood`, `quarter`, `suburb`, `hamlet`. Its usage policy (one request a second, an identifying `User-Agent`) is the job's rate; not load-tested against it.
- **Open-Meteo (asked on 2026-12-01)**. `hourly=temperature_2m,weather_code,wind_speed_10m` with `start_date` = `end_date` and `timezone=UTC` answers 24 values each, in °C, WMO code and km/h. The forecast endpoint answers for days in the past (three days back was tried). The archive endpoint answered 500 `{"error":true,"reason":"Something went wrong."}` for three and six days back, and once for the day before, so a 500 there means "not this day" and not "stop".
- **Postgres 15 `unaccent` and `lower` (the local stack)**. `lower(unaccent(text))` agrees with JavaScript's lower-casing and NFD mark-stripping on every fixture of `tests/fixtures/tokens.json`, Greek, Cyrillic and `İ` among them, with nine letters that do not decompose (`ß æ œ ø đ ð ł þ ı`) spelled out on the TypeScript side.
- **A worker's `navigator.onLine` (Firefox 159 of Playwright 1.65.1)**. After `context.setOffline(true)` and then `false`, a dedicated worker's `navigator.onLine` stays false and it gets no `online` event, while the page gets both. In Chromium the worker's own flag goes false at once, and the page's `offline` event comes a moment later: a worker that waited for the page sent a thought into a network that was meant to be off. So the sync worker stops when either says the network is gone, and takes the page's word that it is back only when the page said so after the worker last saw the network for itself (`workers/sync.worker.ts`). Whether Firefox itself leaves a worker's flag false is not known.
- **Postgres 15 `pg_timezone_names`** is a view that reads the zone files each time: 64 ms a query on the local stack. Never in a trigger.
- **Next.js 16.4.6 standalone** serves a file under `public/` from disk at each request, so a file replaced there is the one served next.
- **Console messages that are not faults (Playwright 1.65.1)**. WebKit: a `fetch` cut off by a reload is "Fetch API cannot load … due to access control checks", the same words as a real refusal; closing a WebSocket before it has opened is logged as an error; a request with the network off is "WebKit encountered an internal error". Registering a service worker with no network is logged as an error in every engine.
- **IndexedDB (Chromium, WebKit and Firefox of Playwright 1.65.1; fake-indexeddb in unit tests)**. A row that lacks a part of a compound index's key is left out of that index, which is how the trash stays out of `page_at`. A write waits for every read transaction on the same store that was opened before it, so a long read in one worker delays a save on the page: the feed's worker reads a changed day by ids and only what is new.
- **A rare long main-thread task in the feed under test (Chromium of Playwright 1.65.1)**. About once in ten runs, a test that jumps and scrolls the demo feed quickly sees one task of half a second to several seconds (once 20 s on a hosted runner). A CPU profile of one such run shows almost none of it in JavaScript: the page's own functions come to tens of milliseconds, and the time is "(program)", the browser's native work, or the process not being run at all. It is not a loop in the feed. What the browser is doing then has not been found.
- **Pointer events made by a program (Chromium of Playwright 1.65.1)**. `getCoalescedEvents()` of a dispatched `PointerEvent` is an empty list, not a list of the event itself, and `setPointerCapture` throws for a pointer id the browser did not make. The pad draws from the event when the list is empty and does not depend on capture. Not yet checked on a real iPhone: Pencil pressure, predicted events, and a palm beside the Pencil.
- **Chromium, as shipped with Playwright 1.65.1**. The Long Tasks and Layout Instability APIs exist only here. Under device emulation every layout-shift entry in the first half second after a navigation has `hadRecentInput: true`, so the e2e invariant keeps its own record of input. With `--disable-frame-rate-limit --disable-gpu-vsync` a page at rest still gets a frame every 18.7 ms. A child's bottom margin collapses through a row with no bottom padding, so the row's border box is shorter than the room it takes. Playwright's fake clock runs `requestAnimationFrame` from timers, which shows up as long `setTimeout` tasks. Playwright's trace recorder adds main-thread tasks over 50 ms to the page it records, and its fake clock empties `performance.getEntriesByType`, so the invariant reads the time of `load` from the event itself.
