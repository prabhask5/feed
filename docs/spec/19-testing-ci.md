# 19 — Testing and CI

All tests live in `tests/` (CI fails on a test file anywhere else), found by glob, as in Stellar.

## Layers

| Layer           | Tool                              | Covers                                                                                                                                                                                                 |
| --------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/unit`    | Vitest                            | `packages/shared`, `packages/local` (with fake-indexeddb), `packages/paper` (determinism, geometry), `packages/ink` (encoding, outline), search, stats, geocoder, sky maths                            |
| `tests/build`   | Vitest                            | Assertions over the output of `pnpm build`: every page is a static shell                                                                                                                               |
| `tests/db`      | Vitest + the local Supabase stack | Migrations, RLS, RPCs, `seq` ordering under concurrency, jobs, TS ↔ SQL parity                                                                                                                         |
| `tests/e2e`     | Playwright                        | Every feature, against the standalone build and the local stack; projects: WebKit iPhone (primary), Chromium iPhone (real touch), Chromium desktop, Firefox desktop, WebKit iPad (Pencil-like pointer) |
| `tests/visual`  | Playwright screenshots            | The baselines of spec 03: fixed demo seed, frozen clock, fonts loaded, both themes, phone and desktop                                                                                                  |
| `tests/perf`    | Playwright traces + worker timers | The budgets of spec 17, on the large seed                                                                                                                                                              |
| `tests/offline` | Playwright                        | The e2e suite's offline-capable specs re-run with the network off after one online launch                                                                                                              |
| `tests/image`   | Shell + Docker                    | A built image run the way a host runs it: not root, healthy, `/data` kept across a restart, demo-only mode                                                                                             |

Every e2e test ends with the screen-wide invariants (no console errors, no long task over 50 ms after the page has loaded, no request to a third-party origin, no layout shift, axe clean), checked by the `page` fixture of `tests/e2e/support/fixtures.ts` on whatever is on screen when the test ends. Long tasks and layout shifts are measured with the Long Tasks and Layout Instability APIs, which only Chromium implements, so the Chromium projects check all five and the WebKit and Firefox projects check the other three. A layout shift is excused only by a real input event in the half second before it; the browser's own `hadRecentInput` flag is not used, because device emulation sets it on every navigation. A third party is any host that is not loopback. The API refusing a caller (400, 401, 403, 423, 429 from `/api/v1/`) is an answer the page shows, not a console error, though Chromium logs it as one; a 5xx, a missing file, or a refusal from anywhere else still fails the test. Two more messages are the network's doing and not the app's, and are let through: a request that fails while the test has the network switched off (or in the moment it changes), and WebKit's words for a request to the Supabase that was cut off by the page being reloaded. Each test calls from an address of its own (`X-Forwarded-For`), because the API's limits are per address and per minute. The layers that need thoughts on a server (the journal's time to cursor and the first sync of a large archive in `tests/perf`, both in the `sync` layer, the journal with the network off in `tests/offline`) use the same journal instance, so the layers stage starts the stack too. The device's side of sync is also tested without a database, against a server in memory that keeps the real one's rules (`tests/support/fake-server.ts`); the SQL tests hold the real one to them. The journal instance keeps its configuration in `tests/.tmp/journal`, which the specs empty and set up again against the local stack (`tests/support/journal.ts`). Traces are recorded only on a retry: the recorder runs inside the page and breaks the long-task invariant by itself.

## Seed archives

The generator lives in `packages/shared/src/seed/` (it also runs in the browser, for the demo) and `tests/support/seed.ts` is its command line (`pnpm dev:seed`). It makes invented archives from a seed and a last day: `small` (2 years, ~1,500 thoughts), `demo` (10 years, ~12,000 thoughts, written to look good) for the demo and baselines, `large` (40 years, 200,000 thoughts, several time zones, DST, places across the world, 5% sketches, replies, edits) for performance. Text comes from a curated invented corpus and templated variety, never from real people's writing. The same generator powers demo mode.

An archive is a pure function of its specification, and so is each of its days: `generateDay(spec, date)` returns one page without building the rest, which is how the demo opens a ten-year archive without a long task. The invented life is lived in three homes in turn (Portland, Edinburgh, Kyoto), with trips elsewhere, so the archive crosses time zones and clock changes.

## Visual baselines

`tests/visual/screens.spec.ts` photographs every screen by day and by night, on a phone (WebKit) and a desktop (Chromium), and compares each with its baseline in `tests/visual/baselines/`. Baselines are drawn on Linux, where CI compares them: the `visual` job uploads the baselines and the screens as it drew them, and the baseline of a new or changed screen is taken from there and committed with the change (the steps are in `docs/development.md`).

## CI

CI is the shared pipeline of [prabhask5/standards](https://github.com/prabhask5/standards), called by `.github/workflows/ci.yml` on pull requests and pushes to `main`. The stages are in `tests/ci.toml`: `static` (format, lint, typecheck, knip, links, hygiene, baked-asset drift by `pnpm bake:check`, configuration doc drift), `unit`, `db`, `build` (build, build assertions, budgets), `e2e` (one job per project, matrix read from the Playwright config), `layers` (`visual`, `perf`, `offline`), and `images` (both variants for both architectures, each run by `tests/image/smoke.sh`). The pipeline's sync check fails when a test file is outside `tests/` or no stage covers it, and its **`ci / required`** check fails unless every stage succeeded; it is the only check the ruleset needs. A stage that passes on its retry, and a test Playwright passed on its retry, are reported as flaky in the run summary and the notification. Actions are pinned by commit (the shared pipeline itself is followed at `main`); Dependabot for npm and Actions. `.githooks/pre-push` runs the `[quick]` checks of `tests/ci.toml` before a push.

Never make CI green by weakening a test, a baseline or a budget.

## Acceptance criteria

- [ ] Every layer above exists and runs in CI; `ci / required` aggregates them.
- [x] Seeds are deterministic (same seed, identical archive) and the large seed meets its shape (counts, zones, DST, sketch share) (unit). (`tests/unit/seed.test.ts`)
- [x] The invariants run after every e2e test (a meta-test that a deliberately bad page fails each invariant). (`tests/e2e/invariants.spec.ts`)
