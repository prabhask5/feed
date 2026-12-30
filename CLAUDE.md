# Feed

Context for anyone, person or AI, who works on this code. What Feed does for its owner is in `README.md`; how it must behave is in `docs/spec/`; this file is the architecture, the rules, and the reasons that are not visible in the code. [`ARCHITECTURE.md`](ARCHITECTURE.md) explains in depth how it works; [`docs/development.md`](docs/development.md) has the commands. When the code and a document disagree, fix one of them in the same change.

## 1. What it is

A self-hosted, single-owner home for passing thoughts, kept for a lifetime. It opens to a blank page. A thought is a few words, kept with the moment and, if the owner likes, the place; the thoughts of a day are that day's newspaper. One Docker container (Next.js) on top of the owner's own Supabase. Surfaces: the web app; the same app on an iPhone's Home Screen, which is the primary experience and works fully offline; and an API that does everything the app does, for a native client. No accounts: one owner, one passcode.

The pillars, used to break ties. They are ordered; when two conflict, the higher one wins.

1. **Writing has no friction.** From the icon to a cursor, from a thought to the next blank page: never a wait, a choice, a question or a spinner. Whatever is added to Feed may not stand between the owner and the page.
2. **Never lose a thought.** A thought is durable on the device the moment it is printed, offline or not, and reaches the server exactly once. Nothing is ever silently dropped, overwritten or rewritten (spec 06).
3. **Fast and smooth, always.** No movement drops a frame and nothing the owner touches waits on the network. Every effect has a budget in `budgets.json`, and CI enforces it (spec 17).
4. **A thing one is glad to hold.** The Edition (spec 23): real type, matte pastel paper, one ink, pictures in dots, sheets that move as paper does. It is never a generic app with a paper skin, and it is held to the approved design frame by frame (spec 19).
5. **Built for fifty years.** It must feel the same with 200,000 thoughts as with 20. Data is plain, exportable, and readable without this app (spec 15).
6. **Private.** One owner. Thought text never leaves the owner's server and Supabase, and no language model ever reads it. The two features that contact a third party send only rounded coordinates, and are off until the owner switches them on (spec 05).

Statistics are for fun and stay on the back page.

Out of scope: language-model features of any kind, more than one user, sharing or social features, reminders, photos, drawing and other attachments, end-to-end encryption, Vercel-style serverless hosting.

## 2. Architecture

pnpm workspaces + Turborepo, the same shape as the owner's Stellar Planner. Internal packages export TypeScript source and are transpiled by Next; there is no per-package build.

| Path                 | What it is                                                                                                                                                            | Spec           |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `apps/web`           | Next.js App Router app: one page with every sheet (`components/edition`), the workers, the service worker, `/api/v1`, server jobs (`lib/server` is the server's half) | 02, 05, 07–16  |
| `packages/press`     | How The Edition looks and moves: pictures, the crossword, type, and the stage with every movement between its sheets. No React                                        | 23             |
| `packages/shared`    | Pure logic for server and client: how a day is laid out, the back page, search, dates and time zones, the thought model, import and export, zod schemas, OpenAPI      | 04, 07, 11, 12 |
| `packages/local`     | The on-device store: IndexedDB schema, outbox, sync engine, search index                                                                                              | 06, 11         |
| `packages/db`        | SQL migrations, the embedded migration bundle and runner                                                                                                              | 04             |
| `packages/ink`       | Reads the drawings thoughts had before The Edition                                                                                                                    | 09             |
| `packages/ui-tokens` | `papers.json` → the papers' CSS variables                                                                                                                             | 23             |
| `dev/`               | Local Supabase stack                                                                                                                                                  | 19             |
| `tests/`             | Every test, and the approved design (`tests/board/approved`)                                                                                                          | 19             |
| `scripts/`           | `check-budgets.mjs`, and what makes the fonts, the icons and the list of places                                                                                       | 17, 20         |

### Data flow

- **The device is the first home of a thought.** The app reads and writes the local store (`packages/local`, IndexedDB) and nothing else. Every sheet, search and count is computed from it, so it all works offline and costs no round trip. The server holds the source of truth, and the local store is a full mirror of it (a drawing's strokes are fetched when looked at, and kept).
- **Outbox.** A write goes into the local store and into an ordered outbox in the same IndexedDB transaction, then the sync engine sends it. Thought ids are client-made UUIDv7, so a create is insert-or-ignore and a replay is harmless. Edits carry the revision they were made on; the server keeps every revision (spec 06).
- **Pull.** Delta sync by a server-assigned monotonically increasing `seq` (not timestamps, which clocks can bend), plus Supabase Realtime while the app is open. A first sync streams in pages, newest first, and today's paper is there from the first page.
- **Rules live in Postgres.** Constraints, triggers and RPC functions decide; objects are prefixed `fd_` in `public` (the Supabase project may host other apps, e.g. Stellar's `sp_` tables), and every table has RLS `user_id = auth.uid()`.
- **`/api/v1`** is a REST facade for other programs and for any other client of the journal (spec 22): `GET /instance` says what the server is to whoever has its address, a client of kind `client` is given its tokens in the answer and renews them at `/auth/refresh`, and `/sync/push` and `/sync/pull` are the device's own `fd_apply_ops` and `fd_pull`. A day's paper, search and the back page are answered by the shared code the device runs, over a copy of the journal the server holds in memory only while the API is being asked (`lib/server/reading.ts`); every write is one of the device's operations. It forwards the caller's bearer token so RLS applies. It answers any origin (`Access-Control-Allow-Origin: *`, never with credentials), which is safe because a cookie is only honoured from the app's own origin.
- **Auth** is Stellar's model: setup creates one hidden Supabase user, `POST /api/v1/auth/passcode` checks the passcode (argon2id) and signs that user in, as `POST /api/v1/auth/passkey` does after a passkey; the browser has a key in an httpOnly cookie that never changes, the refresh token behind it is kept on the server (`/data/sessions.json`), and the access token lives in memory. Only the auth server's own word ends a session. On the device a lock, off until the owner wants it, guards an app that is offline (spec 05).
- **Server jobs** (one loop started from `instrumentation.ts`): migrations at boot, closer place names, weather, the purge of what was thrown away.

## 3. Working on it

```bash
pnpm stack:up            # local Supabase (dev/supabase)
pnpm dev                 # web app on :3000; /setup with the keys in dev/supabase/dev.env
pnpm build && pnpm budgets
pnpm test:board          # the app beside its approved design (after a build)
pnpm tokens              # regenerate the papers' CSS after changing papers.json
pnpm perf                # what measures speed, as a table against budgets.json
```

How a change goes:

1. Read the spec section for the behaviour you touch. Decide what the behaviour should be before writing code.
2. Write the test first, in `tests/`. Then make it pass.
3. Every screen, movement and message is in one of the demo's journeys (`components/demo/journeys.ts`): the owner looks at the design there, and only there. A new one gets its moment where somebody would come by it, reached by pressing what is on the page and never by a jump. (`tests/e2e/shown.spec.ts` reads every text and movement from the source, and fails for what no journey shows.) It belongs to one of the journey's parts, and a journey that has changed is measured again (`pnpm demo:lengths`). Then watch that journey from its beginning, on a phone's size and on a computer's.
4. Update `README.md` for what the owner can see, the spec for behaviour, and this file for what the next developer must know.

Rules:

- **Nothing the owner touches waits on the network.** Sheets read the local store. A write returns when IndexedDB commits. The only screens allowed a network wait are setup and sign-in, and they show it.
- **The first page carries almost nothing.** It is within a kilobyte or so of its budget. Whatever is not needed to write is a chunk or a worker of its own, fetched when the page is at rest.
- **A movement goes through `Stage`**, and nothing else calls `animate`. What ends out of sight is moved with `moveAway`: `move` leaves an element as it was, and it would flash. What flies is a copy, and the sheet itself is whole when the copy has gone. A second press finishes what is moving and starts the next.
- **Only `transform`, `opacity` and `clip-path` move.** Sizes are read once, before a movement. The picture and the crossword are drawn on their own canvases, for under 0.6 s. No live filter. Everything stops for `prefers-reduced-motion`.
- **The look is the approved design's** (`tests/board/approved`). It is never edited to make a test pass; changing it is a design change, called out in the pull request, and needs the owner's approval.
- **The main thread is never held.** What grows with the journal is counted in a worker, once, and after that only what changed is. An `Intl.DateTimeFormat` is built once per time zone, never per row (building one costs about a millisecond).
- **Nothing moves after it is painted**, unless the owner asked for it. Content that arrives later goes into room that was kept for it, or waits behind a slip. A placeholder that grows is a layout shift.
- **Text that changes in place counts as moving**; give it a new element (`key`) instead.
- **Under 120 ms, nothing shows.** What takes longer to read shows its own shape (`Stage.read`), and never a spinner.
- **A page of the demo is the live page.** Never move, resize, reword or leave out anything because it is the demo. What is the demo's own floats over the page and collapses to the dot (spec 18).
- **The demo touches nothing of the owner's.** What a page keeps on the device goes through `kept()`, what it asks a server for through `fetch`, and a file of the app is addressed under `/demo` (spec 18).
- **Budgets are law.** `budgets.json` holds bundle sizes, time to cursor, frame times, search latency and memory at 200,000 thoughts (spec 17). Never raise a budget to pass; make the code fit or explain in the pull request why the budget was wrong, for the owner to approve.
- **Migrations are immutable and idempotent.** Never edit a migration that has shipped; add a new numbered one written so it can re-run, then regenerate the bundle (`pnpm db:bundle`).
- **TS ↔ SQL parity.** Anything computed in both places (day boundaries in the thought's own time zone, tags, the words of a text) shares fixtures, and parity tests hold them together.
- **Never weaken a test** to make it pass without saying why in the pull request. A flaky test is a bug until shown otherwise.
- **What an outside program does is checked against that program** (Supabase, iOS Safari, WebKit, Docker, Nominatim, Open-Meteo) and written down in ARCHITECTURE.md § Outside programs with its version. "The tests pass" is a claim about the fakes.
- Never commit secrets or personal data. Fixtures and demo data are invented; examples use `example.com`.
- TypeScript strict, ESLint, Prettier, knip. CI fails on debug output, to-do markers, stray or large files, skipped tests without a reason and unpinned Actions; Feed's own rules are `[hygiene]` in `tests/ci.toml`.

## 4. Key decisions

- **Stellar's stack and patterns, not its look.** Next.js on the owner's Supabase, a passcode sign-in, setup in the browser, an IndexedDB outbox, `/data` for encrypted config. The owner already runs and backs up this shape (a container platform on the owner's server, which backs up the Supabase database).
- **Local-first with a full mirror**, not a cache of pages. A lifetime of text is small (200,000 thoughts × ~300 bytes ≈ 60 MB at the extreme, far less in practice), and holding all of it makes search, counts and jump-to-any-day instant and offline.
- **One page, many sheets.** Every address is answered with the same page, which reads the address on the device. A move between sheets is then a movement and not a page load, and the server never learns which day is looked at.
- **No animation library and no router beyond the address bar.** `packages/press` is a few hundred lines over the browser's own animations; a library would cost a third of the first page's room.
- **Location is a place name plus coordinates**, resolved first on the device from a bundled city list (offline, private), then optionally refined by the server.
- **The design is compared, not photographed.** The approved prototype and the app are drawn side by side by the same browser, so no pictures are kept, and a difference is the app's.
- **No language-model features.** A journal this private is not sent to a model provider, at the owner's decision.

## 5. Outside programs

What other programs do (Next.js, React, the browsers and Playwright, Postgres and Supabase, IndexedDB and more), each with the version it was checked against, is in [ARCHITECTURE.md § Outside programs](ARCHITECTURE.md#outside-programs). Search it for the program before you change what depends on it, and before you call a test flaky: many of the odd things browsers do under test are explained there. What you find out goes there too.
