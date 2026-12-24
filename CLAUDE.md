# Feed

Context for anyone, person or AI, who works on this code. What Feed does for its owner is in `README.md`; how it must behave is in `docs/spec/`; this file is the architecture, the rules, and the reasons that are not visible in the code. [`ARCHITECTURE.md`](ARCHITECTURE.md) explains in depth how it works; [`docs/development.md`](docs/development.md) has the commands. When the code and a document disagree, fix one of them in the same change.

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
| `packages/press`     | How The Edition looks and moves: the picture, the crossword, and the stage with every movement between its sheets. No React                                                             | 23            |
| `packages/ink`       | The drawing engine for sketches: input, stroke model, rendering, encoding, replay                                                                                                       | 09            |
| `packages/ui-tokens` | `tokens.json` and `papers.json` → CSS variables                                                                                                                                         | 03            |
| `dev/`               | Local Supabase stack                                                                                                                                                                    | 19            |
| `tests/`             | Every test                                                                                                                                                                              | 19            |
| `scripts/`           | `check-budgets.mjs`, the asset bakers                                                                                                                                                   | 17, 21        |

### Data flow

- **The device is the first home of a thought.** The app reads and writes the local store (`packages/local`, IndexedDB) and nothing else. Every screen, search and statistic is computed from the local store, so it all works offline and costs no network round trip. The server holds the source of truth, and the local store is a full mirror of it (thought text and metadata; sketch stroke data on demand, with an offline cache).
- **Outbox.** A write goes into the local store and into an ordered outbox in the same IndexedDB transaction, then the sync engine sends it. Thought ids are client-made UUIDv7, so a create is insert-or-ignore and a replay is harmless. Edits carry the revision they were made on; the server keeps every revision (spec 06).
- **Pull.** Delta sync by a server-assigned monotonically increasing `seq` (not timestamps, which clocks can bend), plus Supabase Realtime while the app is open. A first sync of a large archive streams in pages and the feed is usable from the first page.
- **Rules live in Postgres.** Constraints, triggers and RPC functions decide; objects are prefixed `fd_` in `public` (the Supabase project may host other apps, e.g. Stellar's `sp_` tables), and every table has RLS `user_id = auth.uid()`.
- **`/api/v1`** is a REST facade for other programs (the iOS Shortcut, imports, export) and for any other client of the journal (spec 22): `GET /instance` says what the server is to whoever has its address, a client of kind `client` is given its tokens in the answer and renews them at `/auth/refresh`, and `/sync/push` and `/sync/pull` are the device's own `fd_apply_ops` and `fd_pull`. Search, the doorways and the almanac are answered by the shared code the device runs, over a copy of the journal the server holds in memory only while the API is being asked (`lib/server/reading.ts`); every write is one of the device's operations. It forwards the caller's bearer token so RLS applies. It answers any origin (`Access-Control-Allow-Origin: *`, never with credentials), which is safe because a cookie is only honoured from the app's own origin.
- **Auth** is Stellar's model: a setup wizard creates one hidden Supabase user, `POST /api/v1/auth/passcode` checks the passcode (argon2id) and signs that user in; the refresh token lives in an httpOnly cookie, the access token in memory. On the device a lock screen guards an installed app that is offline (spec 05).
- **Server jobs** (one loop started from `instrumentation.ts`): migrations at boot, place and weather backfill, optional meaning embeddings, the daily nudge push, trash purge.

## 3. Working on it

```bash
pnpm stack:up            # local Supabase (dev/supabase)
pnpm dev                 # web app on :3000; /setup with the keys in dev/supabase/dev.env
pnpm dev:seed            # a realistic invented archive (spec 19); --years 40 --per-day 6 for a large one
pnpm build && pnpm budgets
pnpm bake                # regenerate the baked art, icons and launch images after changing packages/paper
pnpm tokens              # regenerate the CSS variables after changing tokens.json or papers.json
pnpm perf                # the performance harness, as a table against budgets.json
```

How a change goes:

1. Read the spec section for the behaviour you touch. Decide what the behaviour should be before writing code.
2. Write the test first, in `tests/`. Then make it pass.
3. Update `README.md` for what the owner can see, the spec for behaviour, and this file for what the next developer must know.

Rules:

- **Nothing the owner touches waits on the network.** Screens read the local store. A write returns when IndexedDB commits. The only screens allowed a network wait are setup, sign-in and the optional meaning features, and they show it.
- **Art is cooked, not simmered.** Anything procedural (paper grain, sketchy outlines, hatching, ornaments, stamps) is computed once: at build time into baked assets in `apps/web/public/art/`, or at first use and memoized by a stable seed. Nothing artistic is recomputed per frame or per scroll, and no SVG filter (`feTurbulence`, `feDisplacementMap`) runs live in a scrolling view. Spec 03 lists the techniques allowed in each context.
- **Animate only `transform` and `opacity`** in anything that can run during scroll or typing. Larger effects run once, are interruptible, and stop for `prefers-reduced-motion`.
- **The look is moving to The Edition** (spec 23), a newspaper of the day's thoughts, a screen at a time. New screens are made of `packages/press` and the papers in `packages/ui-tokens`, never of the sketchbook; a screen that has not moved keeps spec 03. A movement goes through `Stage`, and nothing else calls `animate`.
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
- **What an outside program does is checked against that program** (Supabase, iOS Safari, WebKit, Docker, Nominatim, Open-Meteo) and written down in ARCHITECTURE.md § Outside programs with its version. "The tests pass" is a claim about the fakes.
- Never commit secrets or personal data. Fixtures and demo data are invented; examples use `example.com`.
- TypeScript strict, ESLint, Prettier, knip. CI fails on debug output, to-do markers, stray or large files, skipped tests without a reason and unpinned Actions; Feed's own rules are `[hygiene]` in `tests/ci.toml`.

## 4. Key decisions

- **Stellar's stack and patterns, not its look.** Next.js on the owner's Supabase, a passcode sign-in, a setup wizard, an IndexedDB outbox, `/data` for encrypted config. The owner already runs and backs up this shape (a container platform on the owner's server, which backs up the Supabase database).
- **Local-first with a full mirror**, not a cache of pages. A lifetime of text is small (200,000 thoughts × ~300 bytes ≈ 60 MB at the extreme, far less in practice), and holding all of it makes search, statistics and jump-to-any-date instant and offline.
- **Sketches are vector strokes in Postgres**, not images in object storage. They are small, replayable, sharp at any size, re-colourable for the night theme, and backed up with the database. No Supabase Storage bucket exists.
- **Location is a place name plus coordinates**, resolved first on the device from a bundled city list (offline, private), then optionally refined by the server.
- **The art is procedural, made in this repo**, from one toolkit (`packages/paper`), so every illustration shares one hand and can be re-rendered for the night theme. No stock illustration packs, no generated raster art.
- **Meaning features run on the owner's server** (a small embedding model in the container) and send nothing anywhere. There are no language-model features: a journal this private is not sent to a model provider, at the owner's decision (spec 14).

## 5. Outside programs

What other programs do (Next.js, React, the browsers and Playwright, Postgres and Supabase, IndexedDB, ONNX Runtime, web push and more), each with the version it was checked against, is in [ARCHITECTURE.md § Outside programs](ARCHITECTURE.md#outside-programs). Search it for the program before you change what depends on it, and before you call a test flaky: many of the odd things browsers do under test are explained there. What you find out goes there too.
