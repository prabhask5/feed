# 02 — Architecture

## Runtime

One Next.js (App Router) server in one container, on the Node release that the `Dockerfile` names. Pages are **static shells**: no thought is ever server-rendered, so every page can be precached by the service worker and opened offline. All data reaches the screen from the local store (spec 06).

```
iPhone Home Screen app / browser
  ├─ components/edition ── the sheets (React), moved by packages/press (no React)
  ├─ packages/local     ── IndexedDB: thoughts, places, settings, outbox, search index
  │      └─ sync engine (Web Worker) ──► Supabase PostgREST / RPC / Realtime  (direct, RLS)
  └─ packages/shared    ── how a day is laid out, search, the back page, time zones
Next.js server (container)
  ├─ /api/v1 (setup, sign-in, and the whole journal for other clients)
  ├─ job loop: migrations at boot, place names, weather, the purge
  └─ /data volume: encrypted configuration, encrypted sessions, secret, lockout
Owner's Supabase (Postgres + PostgREST + Realtime)
```

## One page

Every address is answered with the same page (`next.config.ts` rewrites them to `/`), which is the blank page to write on. The browser reads the address (`lib/edition/address.ts`) and puts the sheet it names on show, or the one that says there is no such page. So a screen is never fetched from the server, a move from one to another is a movement and not a page load, and the server's log never holds a day or a thought's id. The demo is the same page under `/demo`, with an invented server around it (spec 18). Files are under `/demo` as well (`assetPrefix` and the rewrites in `next.config.ts`), so that a gate in front of the app need only leave out `/demo` and `/api`.

## Threads on the client

The main thread draws and listens, and nothing else. Whatever grows with the journal is done in a worker, each fetched when it is first needed:

| Worker           | What it does                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `sync.worker`    | The network side of sync: sends the outbox, writes what is pulled into IndexedDB (spec 06)   |
| `search.worker`  | Opens and keeps the search index, and answers each letter (spec 11)                          |
| `back.worker`    | Counts the days for the papers and a year for the back page; keeps the counts (specs 11, 12) |
| `lock.worker`    | argon2id, for the lock (spec 05)                                                             |
| `places.worker`  | The list of places, and the name of a spot (spec 10)                                         |
| `ink.worker`     | Reads a drawing's strokes into paths (spec 09)                                               |
| `archive.worker` | Export and import (spec 15)                                                                  |
| `opening.worker` | Draws how Feed opens, so that nothing the page does at its start holds it up (spec 23)       |
| `demo.worker`    | Invents the demo's journal, and is its server                                                |

They live in `apps/web/workers` and are bundled with esbuild outside Next by `apps/web/scripts/build-workers.mjs` into `public/workers/` (WebKit strips the URL fragment Turbopack's own worker loader needs).

## Server jobs

One loop started from `instrumentation.ts`, each job idempotent and resumable:

| Job     | What it does                                                          | Spec |
| ------- | --------------------------------------------------------------------- | ---- |
| migrate | Applies the embedded migrations at boot (tried again, never throws)   | 04   |
| place   | Neighbourhood names for the places a device named, if that is on      | 10   |
| weather | The weather for thoughts with coordinates and none yet, if that is on | 10   |
| purge   | Deletes for good what was thrown away more than thirty days ago       | 07   |

## Configuration

The setup wizard writes `config.json` (AES-256-GCM, key from `APP_SECRET`, generated into `/data/secret` when not set). Environment variables override the wizard: `APP_SECRET`, `PUBLIC_APP_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `RESET_PASSCODE`, `FEED_DEMO_ONLY` (spec 18), and `FEED_DATA_DIR` for running outside the container. A saved configuration that cannot be decrypted (another `APP_SECRET`) is reported by the health check as `config: failing` and explained by the setup page.

Setting up goes by three things (spec 18 has the sheets). **Connect**: the Supabase URL and its two keys are checked one by one (the address answers, each key is the key it should be and is accepted) and saved only when every check passes. **Database**: migrations run over the Postgres connection string when there is one, otherwise through the pg-meta endpoint a self-hosted Supabase offers the service role; with neither, it offers the SQL to paste and checks that it was run. The same happens at every start, beside the server starting, so an update needs no step from the owner. **Passcode** (spec 05). The full table is generated into `docs/configuration.md` from one source.

## Acceptance criteria

- [x] Every page is a static shell: a test builds the app and asserts no page's HTML contains thought text from the seed. (`tests/build/static-shell.test.ts`)
- [x] A long-task observer in the e2e suite fails any test in which the main thread runs a task over 50 ms once the page has loaded: while reading, typing, searching or moving between sheets (spec 17). (`tests/e2e/support/invariants.ts`; `tests/e2e/invariants.spec.ts` "a long task fails")
- [x] Each server job is idempotent: running it twice over the same state changes nothing the second time (db tests per job). (migrations: `tests/db/migrations.test.ts` "running them again changes nothing"; the purge: `tests/db/sync.test.ts` (a second run finds nothing); place and weather: `tests/db/jobs.test.ts`)
- [x] `docs/configuration.md` matches the configuration source (unit test). (`tests/unit/configuration.test.ts`)
