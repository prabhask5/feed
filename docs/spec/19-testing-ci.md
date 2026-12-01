# 19 — Testing and CI

All tests live in `tests/` (CI fails on a test file anywhere else), found by glob, as in Stellar.

## Layers

| Layer | Tool | Covers |
|---|---|---|
| `tests/unit` | Vitest | `packages/shared`, `packages/local` (with fake-indexeddb), `packages/paper` (determinism, geometry), `packages/ink` (encoding, outline), search, stats, geocoder, sky maths |
| `tests/db` | Vitest + the local Supabase stack | Migrations, RLS, RPCs, `seq` ordering under concurrency, jobs, TS ↔ SQL parity |
| `tests/e2e` | Playwright | Every feature, against the standalone build and the local stack; projects: WebKit iPhone (primary), Chromium iPhone (real touch), Chromium desktop, Firefox desktop, WebKit iPad (Pencil-like pointer) |
| `tests/visual` | Playwright screenshots | The baselines of spec 03: fixed demo seed, frozen clock, fonts loaded, both themes, phone and desktop |
| `tests/perf` | Playwright traces + worker timers | The budgets of spec 17, on the large seed |
| `tests/offline` | Playwright | The e2e suite's offline-capable specs re-run with the network off after one online launch |

Every e2e test ends with the screen-wide invariants (no console errors, no long task over 50 ms, no request to a third-party origin, no layout shift, axe clean).

## Seed archives

`tests/support/seed.ts` generates invented archives from a seed: `small` (2 years, ~1,500 thoughts) for e2e, `demo` (10 years, ~12,000 thoughts, written to look good) for the demo and baselines, `large` (40 years, 200,000 thoughts, several time zones, DST, places across the world, 5% sketches, replies, edits) for performance. Text comes from a curated invented corpus and templated variety, never from real people's writing. The same generator powers demo mode.

## CI

`.github/workflows/ci.yml` on pull requests and pushes to `main`: `static` (format, lint, typecheck, knip, links, hygiene, test location, baked-asset drift, token drift, configuration doc drift), `unit`, `db`, `build` (build, budgets, image), `e2e` (one job per project, matrix read from the Playwright config), `visual`, `perf`, `offline`, `images` (both architectures), and **`required`**, which fails unless every other job succeeded. `required` is the only check the ruleset needs. Actions are pinned by commit; Dependabot for npm and Actions.

Never make CI green by weakening a test, a baseline or a budget.

## Acceptance criteria

- [ ] Every layer above exists and runs in CI; `required` aggregates them.
- [ ] Seeds are deterministic (same seed, identical archive) and the large seed meets its shape (counts, zones, DST, sketch share) (unit).
- [ ] The invariants run after every e2e test (a meta-test that a deliberately bad page fails each invariant).
