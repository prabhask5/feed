# 02 — Architecture

## Runtime

One Next.js (App Router) server in one container, on Node 24. Pages are **static shells**: no thought is ever server-rendered, so every page can be precached by the service worker and opened offline. All data reaches the screen from the local store (spec 06).

```
iPhone PWA / browser
  ├─ UI (React, App Router shells)
  ├─ packages/local  ── IndexedDB: thoughts, sketches, outbox, search index, settings
  │      └─ sync engine (Web Worker) ──► Supabase PostgREST / RPC / Realtime  (direct, RLS)
  ├─ packages/paper  ── baked art + memoized sketchy geometry
  └─ packages/ink    ── drawing canvas
Next.js server (container)
  ├─ /api/v1 (auth, setup, import/export, integrations, place refine proxy)
  ├─ job loop: migrations at boot, place/weather backfill, embeddings, nudges, trash purge
  └─ /data volume: encrypted config, secret, lockout
Owner's Supabase (Postgres + PostgREST + Realtime + pgvector)
```

## Threads on the client

- **Main thread**: rendering and input only. It must never parse a sync page, build a search index, compute statistics over the archive, or encode a sketch.
- **Sync worker** (`packages/local/src/worker.ts`): owns the network side of sync and writes pulled rows into IndexedDB in batches.
- **Query worker**: runs search, statistics and the explore queries over IndexedDB and the in-memory index, and answers the main thread with small results. A query is cancellable; a new keystroke cancels the old search.
- Workers live in `apps/web/workers`, are built into `public/workers/` by `apps/web/scripts/build-workers.mjs`, and are started after `load`. They are bundled with esbuild outside Next (Stellar's lesson: WebKit strips the URL fragment Turbopack's worker bootstrap needs).

## Server jobs

One loop started from `instrumentation.ts`, every 5 s, each job idempotent and resumable:

| Job     | What it does                                                                                      | Spec |
| ------- | ------------------------------------------------------------------------------------------------- | ---- |
| migrate | applies embedded migrations at boot (retried, never throws)                                       | 04   |
| place   | refines places for thoughts that have coordinates but only a city-level name, if refinement is on | 10   |
| weather | fills weather for thoughts with coordinates and none yet (live or historical), if weather is on   | 10   |
| meaning | embeds new or edited thoughts, if meaning is on                                                   | 14   |
| nudge   | sends the day's nudge push at its random time, if nudges are on                                   | 13   |
| purge   | hard-deletes thoughts in the trash for more than 30 days                                          | 08   |

## Configuration

Stellar's model: the setup wizard writes `config.json` (AES-256-GCM, key from `APP_SECRET`, generated into `/data/secret` when not set). Environment variables override the wizard: `APP_SECRET`, `PUBLIC_APP_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `RESET_PASSCODE`, `FEED_DEMO_ONLY` (spec 18), and `FEED_DATA_DIR` for running outside the container. A saved configuration that cannot be decrypted (another `APP_SECRET`) is reported by the health check as `config: failing` and explained by the setup page.

The wizard has three steps. **Connect**: the Supabase URL and its two keys are checked one by one (the address answers, each key is the key it should be and is accepted) and saved only when every check passes. **Database**: migrations run over the Postgres connection string when there is one, otherwise through the pg-meta endpoint a self-hosted Supabase offers the service role; with neither, the wizard offers the SQL to paste and checks that it was run. The same happens at every start, beside the server starting, so an update needs no step from the owner. **Passcode** (spec 05). The full table is generated into `docs/configuration.md` from one source.

## Acceptance criteria

- [x] Every page is a static shell: a test builds the app and asserts no page's HTML contains thought text from the seed. (`tests/build/static-shell.test.ts`)
- [x] A long-task observer in the e2e suite fails any test in which the main thread runs a task over 50 ms once the page has loaded: during scroll, typing, search or navigation (spec 17). (`tests/e2e/support/invariants.ts`; `tests/e2e/invariants.spec.ts` "a long task fails")
- [x] Each server job is idempotent: running it twice over the same state changes nothing the second time (db tests per job). (migrations: `tests/db/migrations.test.ts` "running them again changes nothing"; the purge: `tests/db/sync.test.ts` (a second run finds nothing); place and weather: `tests/db/jobs.test.ts` "…once"; the nudge: `tests/db/jobs.test.ts`, `tests/unit/nudge.test.ts`; meaning and the constellation: `tests/db/meaning.test.ts`, `tests/unit/meaning-job.test.ts`)
- [x] `docs/configuration.md` matches the configuration source (unit test). (`tests/unit/configuration.test.ts`)
