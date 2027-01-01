# Feed

A self-hosted home for passing thoughts, for one person, kept for a lifetime: a Next.js server in one container, on a Supabase of the owner's. "The owner", here and in the code, is that person, whoever runs an instance. How it works is in [ARCHITECTURE.md](ARCHITECTURE.md), how it must behave in [docs/spec/](docs/spec/README.md), the commands in [docs/development.md](docs/development.md). This file is what one cannot see in the code: what outranks what, the rules, and why.

The pillars, used to break ties. They are ordered; when two conflict, the higher one wins.

1. **Writing has no friction.** From the icon to a cursor, from a thought to the next blank page: never a wait, a choice, a question or a spinner. Whatever is added to Feed may not stand between the owner and the page.
2. **Never lose a thought.** A thought is durable on the device the moment it is printed, offline or not, and reaches the server exactly once. Nothing is ever silently dropped, overwritten or rewritten (spec 06).
3. **Fast and smooth, always.** No movement drops a frame and nothing the owner touches waits on the network. Every effect has a budget in `budgets.json`, and CI enforces it (spec 17).
4. **A thing one is glad to hold.** The Edition (spec 23): real type, matte pastel paper, one ink, pictures in dots, sheets that move as paper does. It is never a generic app with a paper skin, and it is held to the approved design frame by frame (spec 19).
5. **Built for fifty years.** It must feel the same with 200,000 thoughts as with 20. Data is plain, exportable, and readable without this app (spec 15).
6. **Private.** One owner. Thought text never leaves the owner's server and Supabase, and no language model ever reads it. The two features that contact a third party send only rounded coordinates, and are off until they are switched on (spec 05).

Out of scope: language-model features of any kind, more than one user, sharing or social features, reminders, photos, drawing and other attachments, end-to-end encryption, serverless hosting.

## Layout

| Path                 | What it is                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`           | The app: `components/edition` (every sheet), `components/demo`, `lib/client` and `lib/edition`, `lib/server`, `workers`, `sw` |
| `packages/press`     | How The Edition looks and moves. No React                                                                                     |
| `packages/shared`    | Pure logic for server and client, and the API's schemas                                                                       |
| `packages/local`     | The on-device store: IndexedDB, outbox, sync, search                                                                          |
| `packages/db`        | SQL migrations and their runner                                                                                               |
| `packages/ink`       | Reads the drawings thoughts had before The Edition                                                                            |
| `packages/ui-tokens` | `papers.json` → the papers' CSS                                                                                               |
| `dev/`               | The local Supabase, and stand-ins for the services that are not Feed's                                                        |
| `ios/`               | The iPhone app: `Core` (rules, store, sync), `App`, `Shared`, `Widgets`, `Share`, `Tests` ([ARCHITECTURE.md § The iPhone app](ARCHITECTURE.md#the-iphone-app)) |
| `tests/`             | Every test, and the approved design (`tests/board/approved`)                                                                  |

## Rules

- **Nothing the owner touches waits on the network.** Sheets read the local store. A write returns when IndexedDB commits. The only screens allowed a network wait are setup and sign-in, and they show it.
- **The first page carries almost nothing.** It is within a kilobyte or so of its budget. Whatever is not needed to write is a chunk or a worker of its own, fetched when the page is at rest.
- **A movement goes through `Stage`**, and nothing else calls `animate`. What ends out of sight is moved with `moveAway`: `move` leaves an element as it was, and it would flash. What flies is a copy, and the sheet itself is whole when the copy has gone. A second press finishes what is moving and starts the next.
- **Only `transform`, `opacity` and `clip-path` move.** Sizes are read once, before a movement. The picture and the crossword are drawn on their own canvases, for under 0.6 s. No live filter. Everything stops for `prefers-reduced-motion`.
- **The look is the approved design's** (`tests/board/approved`). It is never edited to make a test pass; changing it is a design change and needs the maintainer's approval, so open an issue first.
- **The main thread is never held.** What grows with the journal is counted in a worker, once, and after that only what changed is. An `Intl.DateTimeFormat` is built once per time zone, never per row (building one costs about a millisecond).
- **Nothing moves after it is painted**, unless the owner asked for it. Content that arrives later goes into room that was kept for it, or waits behind a slip. A placeholder that grows is a layout shift.
- **Text that changes in place counts as moving**; give it a new element (`key`) instead.
- **No wait is silent.** What was pressed and asks the server goes through `waits()` (`lib/edition/waits.ts`): ink runs along it until there is an answer, and a second press does nothing.
- **Under 120 ms, nothing shows.** What takes longer to read shows its own shape (`Stage.read`), and never a spinner.
- **A page of the demo is the live page.** Never move, resize, reword or leave out anything because it is the demo. What is the demo's own floats over the page and collapses to the dot (spec 18).
- **The demo touches nothing of the owner's.** What a page keeps on the device goes through `kept()`, what it asks a server for through `fetch`, and a file of the app is addressed under `/demo` (spec 18).
- **Budgets are law.** `budgets.json` holds bundle sizes, time to cursor, frame times, search latency and memory at 200,000 thoughts (spec 17). Never raise a budget to pass; make the code fit, or explain in the pull request why the budget was wrong, for the maintainer to decide.
- **Migrations are immutable and idempotent.** Never edit a migration that has shipped; add a new numbered one written so it can re-run, then regenerate the bundle (`pnpm db:bundle`).
- **TS ↔ SQL parity.** Anything computed in both places (day boundaries in the thought's own time zone, tags, the words of a text) shares fixtures, and parity tests hold them together.
- **What an outside program does is checked against that program** (Supabase, iOS Safari, WebKit, Docker, Nominatim, Open-Meteo) and written down in ARCHITECTURE.md § Outside programs with its version. "The tests pass" is a claim about the fakes.
- **Whoever is asked can fail.** An answer from outside (Supabase, the geocoder, the weather) can be late, refused, cut off half way, "too many requests", or a page of something in between. Each of these has a stand-in that does it on request (`dev/stand-ins`), and a test. Nothing is settled by a failure, and one bad answer does not keep the rest waiting.
- **Every screen, movement and message is in one of the demo's journeys** (`components/demo/journeys.ts`), at a moment where somebody would come by it, reached by pressing what is on the page and never by a jump. `tests/e2e/shown.spec.ts` reads every text and movement from the source and fails for what no journey shows.
- **The iPhone app is a client like any other**: an address and a token, and nothing of an owner's is built in. What the web app and it both work out (the day of a thought, sizes, clues, what is found) is the same by test (`ios/Tests/Core/golden.json`, made by the web app's own code). A new screen or state is a step in `ios/App/Demo/steps.json`, all of it in `#if STEPS`.
- Fixtures and demo data are invented, and examples use `example.com`. Nothing in the repository names a particular host.

## What is made from something else

| Changed                                | Run                                        |
| -------------------------------------- | ------------------------------------------ |
| `packages/ui-tokens/papers.json`       | `pnpm tokens`                              |
| `packages/db/migrations/`              | `pnpm db:bundle`                           |
| `packages/shared/src/configuration.ts` | `pnpm docs:config`                         |
| `scripts/icon/`                        | `pnpm icons`                               |
| The characters or faces that Feed sets | `pnpm fonts`                               |
| A journey of the demo                  | `pnpm demo:lengths <address> <its number>` |
| How the app looks                      | `pnpm screenshots`                         |

## Decisions, and why

- **One container, and a Supabase that the owner already has.** Setup is in the browser, the configuration is encrypted in `/data`, and everything that matters is in Postgres, which self-hosters know how to back up.
- **Local-first with a full mirror**, not a cache of pages. A lifetime of text is small (200,000 thoughts × ~300 bytes ≈ 60 MB at the extreme, far less in practice), and holding all of it makes search, counts and jump-to-any-day instant and offline.
- **One page, many sheets.** Every address is answered with the same page, which reads the address on the device. A move between sheets is then a movement and not a page load, and the server never learns which day is looked at.
- **No animation library and no router beyond the address bar.** `packages/press` is a few hundred lines over the browser's own animations; a library would cost a third of the first page's room.
- **Location is a place name plus coordinates**, resolved first on the device from a bundled city list (offline, private), then optionally refined by the server.
- **The design is compared, not photographed.** The approved prototype and the app are drawn side by side by the same browser, so no pictures are kept, and a difference is the app's.
- **No language-model features.** A journal this private is not sent to a model provider.

## Outside programs

What other programs do (Next.js, React, the browsers and Playwright, Postgres and Supabase, IndexedDB and more), each with the version it was checked against, is in [ARCHITECTURE.md § Outside programs](ARCHITECTURE.md#outside-programs). Search it for the program before you change what depends on it, and before you call a test flaky: many of the odd things browsers do under test are explained there. What you find out goes there too.
