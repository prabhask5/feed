# Milestones

Ordered. Each milestone names the spec sections it implements; their acceptance criteria are the definition of done. Tick a box only when its test exists and passes, and name the test next to it.

**The goal is a public, solo-maintained open-source repository with no artifacts of how it was built** ([spec 21](spec/21-public-readiness.md)). **Every milestone ends clean**, with the same cleanup pass as its last box, mostly enforced by `scripts/check-hygiene.sh`:

- remove any stub, shim or fallback the milestone superseded;
- no debug output, commented-out code, or untracked to-dos (allowed only as `TODO(M<n>)`, removed by that milestone);
- decisions are written into the spec **as fact**; scratch code and notes deleted;
- no unused code, files or dependencies; new dependencies listed in spec 20;
- docs updated for what shipped, nothing describing behaviour that does not exist.

**Every milestone keeps the budgets green** ([spec 17](spec/17-performance.md)). From M2 on, each milestone that adds a screen adds its performance trace and visual baselines in the same pull request.

**Order rationale:** deployment and previews first, so the owner can review the look on the phone from the start. Then the art and design system _before_ the data layer, because the look is the product and every feature is built inside it, and because the design can be judged on the demo archive with no backend. The performance harness lands with the design system, so the art is shaped by its budgets from day one rather than tuned after. Then the local-first data core, then features in the order the owner will use them: capture and the feed, sketching, place, search, the almanac, sparks, meaning. A dedicated performance pass on a real iPhone and the release close it.

## M0 — Scaffold, CI and previews

Specs: CLAUDE.md, 02, 18 (image, Dokploy, previews, demo-only mode), 19 (CI skeleton, seeds `small` and `demo`), 20, 21

- [x] pnpm + Turborepo workspace with every package of CLAUDE.md §2 as an empty, typechecked package; Next.js app with one static shell page (`pnpm typecheck`; `tests/e2e/shell.spec.ts`)
- [x] `tests/` layout, Vitest and Playwright configs, the e2e invariants (no console errors, no long tasks, no third-party requests, no layout shift, axe) and their meta-test (`tests/e2e/invariants.spec.ts`)
- [x] Seed generator: deterministic `small` and `demo` archives; the `demo` corpus written to read like a real person's ten years (`tests/unit/seed.test.ts`)
- [x] CI with every job of spec 19 (jobs with nothing to test yet pass trivially) and `required`; `budgets.json` and `check-budgets.mjs` with the bundle budgets; Dependabot; Actions pinned (`.github/workflows/ci.yml`; `scripts/check-budgets.mjs` in the `build` job; `unpinned-action` in `tests/unit/hygiene.test.ts`)
- [x] `check-hygiene.sh` (normal and `--release`) with its fixture tests, test-location guard, link check (`tests/unit/hygiene.test.ts`; `pnpm links`)
- [x] Dockerfile (full/lite targets), compose file, health endpoint; `FEED_DEMO_ONLY` mode serving a placeholder demo page (`tests/image/smoke.sh`; `tests/e2e/demo-only.spec.ts`; `tests/e2e/health.spec.ts`; `tests/unit/health.test.ts`)
- [ ] Dokploy Application with auto-deploy and `preview`-label previews in demo-only mode (owner actions listed in the PR)
- [x] `LICENSE`, `SECURITY.md`, `CHANGELOG.md`, README saying what exists so far (`pnpm links`)
- [x] Cleanup pass (`pnpm hygiene`, `pnpm knip`)

## M1 — Art toolkit and three directions (owner picks the look)

Specs: 03 (toolkit, directions, motion, process steps 1–2), 01 (screens, words)

- [x] `packages/paper`: sketchy stroke, fills, paper stocks (baked), edges, attachments, stamps, 60+ ornaments, sky sketches, chart primitives; all deterministic with unit tests; `pnpm bake` reproducible with the drift check (`tests/unit/paper.test.ts`; `tests/unit/bake.test.ts`)
- [x] `/design` specimen page of every primitive in both themes (`tests/e2e/design.spec.ts` "the specimen shows every primitive")
- [x] Font candidates self-hosted and subset; a type specimen per direction (`tests/e2e/design.spec.ts` "type"; `scripts/fonts.ts`)
- [x] Directions A, B and C as working screens on the `demo` archive (in memory): feed (phone, desktop, a year title page), composer and stamp moment, sketch in progress (canvas mock is fine), search results, places map, a year book, lock screen, night feed (`tests/e2e/design.spec.ts`, on the chosen direction; all three were built and reviewed before the choice)
- [x] Each direction measured against the scroll and time-to-cursor budgets on the demo archive (numbers in the PR), so the owner chooses between looks that are all fast (`tests/perf/design.spec.ts`)
- [x] Preview deployment; screenshots of every required screen of every direction in the PR; **owner chooses** (Owner action) (reviewed from screenshots of every screen of every direction; the owner chose C)
- [x] The chosen direction written into spec 03 as fact; the unchosen directions' code removed (spec 03 "The look"; `tests/unit/art-rules.test.ts`)
- [x] Cleanup pass (`pnpm hygiene`, `pnpm knip`)

## M2 — Design system, shell and the performance harness

Specs: 03 (tokens, components, icons, night, motion, baselines), 07 (layout, virtualization, scrubber on demo data), 16 (manifest, icons, splash, safe areas, service worker shell), 17 (harness and budgets)

- [x] Tokens and components in the approved direction; drawn icons; night theme (`tests/unit/tokens.test.ts`; `tests/visual/screens.spec.ts`)
- [x] Feed shell on the demo archive: pages, year title pages, months, quiet gaps, pinned strip, virtualized scroll with off-main-thread heights, scrubber, jump to date (`tests/e2e/feed.spec.ts`; `tests/unit/feed.test.ts`)
- [x] The stamp and other motions, reduced-motion variants (`tests/e2e/feed.spec.ts` "with reduced motion")
- [x] Manifest, icon and splash art, safe areas, service worker precache of the shell (`tests/unit/pwa.test.ts`; `tests/e2e/pwa.spec.ts`)
- [x] Large seed (200,000) and `tests/perf`: time to cursor, scroll frame times, long tasks, CLS, memory; all in CI against `budgets.json`; `pnpm perf` (`tests/unit/seed.test.ts`; `tests/perf/feed.spec.ts`; `pnpm perf`)
- [ ] Visual baselines for every screen built so far (`tests/visual/screens.spec.ts`, committed); **owner approves** them in the PR
- [x] Cleanup pass (`pnpm hygiene`, `pnpm knip`)

## M3 — Data, auth and lock

Specs: 04, 05, 02 (configuration), 15 (API foundation)

- [x] Migrations for every table, trigger, index and policy; `seq` with the concurrency test; tags and time-zone parity fixtures (`tests/db/*.test.ts`; `tests/unit/parity.test.ts`)
- [x] Setup wizard, encrypted config, passcode sign-in, lockout, `RESET_PASSCODE`, sessions, devices, API tokens (`tests/e2e/setup.spec.ts`, `tests/e2e/auth.spec.ts`, `tests/e2e/restart.spec.ts`; `tests/unit/server.test.ts`. The Settings screens for devices and tokens come with Settings; their API is here)
- [x] Lock screen with offline verifier, timeout, optional WebAuthn unlock; no thought text in the DOM while locked (`tests/e2e/lock.spec.ts`; `tests/unit/lock.test.ts`; `tests/perf/lock.spec.ts`. The timeout's setting and switching the passkey off come with Settings)
- [x] `/api/v1` plumbing: envelope, rate limits, OpenAPI document; headers and CSP (`tests/unit/api.test.ts`; `tests/e2e/auth.spec.ts`)
- [x] Cleanup pass (`scripts/check-hygiene.sh`, knip)

## M4 — Local-first core

Specs: 06, 16 (offline, updates, storage persistence)

- [x] `packages/local`: store, versioned upgrades, outbox with dead letters, sync worker (send, pull by `seq`, initial newest-first pass, Realtime trigger), multi-tab leader (`tests/unit/local.test.ts`; `tests/db/sync.test.ts`; `tests/e2e/sync.spec.ts`. The leader is chosen with the Web Locks API)
- [x] Every acceptance test of spec 06, including the two-device offline convergence test and the large first sync (see spec 06; `tests/perf/sync.spec.ts`)
- [x] The whole app opens and reads offline after one online launch; updates activate on next launch (`tests/offline/journal.spec.ts`; `tests/e2e/pwa.spec.ts` "a new edition waits")
- [x] Cleanup pass (`scripts/check-hygiene.sh`, knip)

## M5 — Capture and the real feed

Specs: 08, 07 (on real data)

- [x] Composer: time to cursor budgets, drafts, tags and emphasis, stamp, backdating (`tests/e2e/composer.spec.ts`; `tests/perf/journal.spec.ts`)
- [x] Thought view, edit with revisions and diff, delete/Undo/trash/purge, swipe and long-press actions, pin (`tests/e2e/thought.spec.ts`; `tests/db/sync.test.ts`; `tests/unit/diff.test.ts`. Swipe right for reply comes with replies; a long press opens the same sheet as a tap)
- [x] Feed on real synced data with every spec 07 criterion; scroll restoration (`tests/e2e/journal.spec.ts`; `tests/perf/sync.spec.ts`; `tests/e2e/thought.spec.ts`)
- [x] Cleanup pass (`scripts/check-hygiene.sh`, knip)

## M6 — Sketching

Specs: 09

- [x] `packages/ink`: input with coalesced/predicted events, pressure, palm rejection, tools, inks, undo/redo, zoom (`tests/unit/ink.test.ts`, `tests/e2e/sketch.spec.ts`)
- [x] Encoding in a worker, storage, on-demand fetch and cache, SVG rendering in the feed, night re-colouring, replay (`tests/unit/ink.test.ts`, `tests/unit/local.test.ts` "a thought with a drawing", `tests/db/sync.test.ts` "sketches", `tests/e2e/sketch.spec.ts`; the cap on kept sketches is `tests/unit/local.test.ts` "fetched drawings are kept up to a size…")
- [x] Latency and long-task budgets for drawing (`tests/perf/sketch.spec.ts`)
- [x] Cleanup pass

## M7 — Place, weather and sky

Specs: 10

- [x] Location switch and fix handling (late fixes), offline geocoder data build and lookup, place reuse and rename, coordinate clearing (`tests/e2e/place.spec.ts`, `tests/unit/fix.test.ts`, `tests/unit/geo.test.ts`, `tests/unit/local.test.ts` "places", `tests/db/sync.test.ts` "places and settings")
- [x] Server place refinement and weather jobs (off by default), with fakes in tests (`tests/unit/outside.test.ts`, `tests/db/jobs.test.ts`, `tests/e2e/place.spec.ts`)
- [x] Moon, sun and seasons; stamps and day headers show them (`tests/unit/sky.test.ts`, `tests/unit/paper.test.ts`, `tests/e2e/place.spec.ts` "…a thought written after dark has a star"; the seasons are worked out and first drawn by the almanac, M9)
- [ ] iOS geolocation behaviour verified on a device (Owner action) and recorded in CLAUDE.md §5
- [x] Cleanup pass

## M8 — Search and explore

Specs: 11

- [x] Query worker, incremental persisted index, query language, highlighted results with the year histogram, budgets (`tests/unit/search.test.ts`, `tests/unit/keeper.test.ts`, `tests/e2e/search.spec.ts`, `tests/perf/search.spec.ts`)
- [x] On this day (and its feed note), riffle, places map with baked pencil coastlines, the clock, the index, word lens, sketchbook, threads, echoes (without meaning) (`tests/e2e/explore.spec.ts`, one test for each doorway, in every browser; `tests/unit/search.test.ts` for the counting. Constellation is M11; visual baselines of the doorways are not made)
- [x] Offline suite covers all of it (`tests/offline/journal.spec.ts`)
- [x] Cleanup pass

## M9 — Almanac

Specs: 12

- [x] Life page and year books with every statistic, drawn charts with accessible tables, incremental caching, parity with SQL (`tests/unit/almanac.test.ts`, `tests/unit/almanac-keeper.test.ts`, `tests/db/almanac.test.ts`, `tests/e2e/almanac.spec.ts`)
- [x] Visual baselines and budgets (`life-*` and `yearbook-*` in `tests/visual/baselines`; `tests/perf/almanac.spec.ts`)
- [x] Cleanup pass

## M10 — Sparks, import, export and print

Specs: 13, 15

- [x] Prompt deck, replies to past self and threads, nudges via web push, the iOS Shortcut (documented and tested against the API), `/new?text=` (`tests/e2e/sparks.spec.ts`, `tests/e2e/nudge.spec.ts`, `tests/e2e/shortcut.spec.ts`, `tests/unit/nudge.test.ts`, `tests/unit/prompts.test.ts`)
- [x] Export zip, import of every format with preview and idempotency, the full API, the printable year (`tests/e2e/archive.spec.ts`, `tests/e2e/api.spec.ts`, `tests/e2e/print.spec.ts`, `tests/unit/archive.test.ts`, `tests/unit/zip.test.ts`, `tests/perf/sync.spec.ts`)
- [x] Cleanup pass (`pnpm hygiene`, `pnpm knip`)

## M11 — Meaning

Specs: 14

- [x] Model chosen by benchmark and recorded; meaning job with CPU cap; pgvector migration when switched on (spec 14 "As built"; `tests/model/model.test.ts`, `tests/unit/meaning-job.test.ts`, `tests/db/meaning.test.ts`, `tests/e2e/meaning.spec.ts`)
- [x] Related thoughts, search by meaning, constellation with UMAP coordinates synced and an offline canvas at frame budget, themes over time (`tests/e2e/meaning.spec.ts`, `tests/perf/constellation.spec.ts`, `tests/unit/constellation.test.ts`, `tests/unit/meaning-map.test.ts`, `tests/db/meaning.test.ts`)
- [x] `feed-lite` image without the model (`tests/image/smoke.sh`)
- [x] Cleanup pass (`pnpm hygiene`, `pnpm knip`)

## M12 — Performance and polish on a real iPhone

Specs: 17, 16, 03

- [ ] Owner runs the large seed on a real iPhone (Owner action): time to cursor, scroll, search, almanac, drawing measured and recorded in CLAUDE.md §5; every miss fixed
- [ ] A design polish pass with the owner on the preview: every screen, both themes; baselines updated with approval
- [x] Soak test (20 minutes of mixed use) flat in memory (`tests/soak/soak.spec.ts`: on the laptop 758 thoughts written in 20 minutes, heap 8.7 MB early and 10.0 MB late)
- [x] Cleanup pass (`pnpm hygiene`, `pnpm knip`, `pnpm format:check`, `pnpm links` green on main; the specs' "not built" notes are gone but for roads and rivers on the map)

## M14 — The API, whole

Specs: 22, 15. Built before the release of M13; numbered after it because it was asked for after it.

- [x] `GET /instance`; sign-in for a client that keeps its own tokens, `auth/refresh`; cross-origin calls with a bearer token (`tests/e2e/client.spec.ts`)
- [x] `sync/push` and `sync/pull`, for a client with its own copy (`tests/e2e/client.spec.ts`)
- [x] Thoughts in full (place, sketch, reply, card; restore, delete for good, trash, thread, location), sketches, places, settings, prompt cards (`tests/e2e/client-resources.spec.ts`)
- [x] Search in the whole query language, the doorways and the almanac, by the app's own code on the server (`tests/e2e/client-reading.spec.ts`)
- [x] Parity: one API-only e2e for each feature of spec 22's table; every route in OpenAPI and `docs/api.md` (`tests/unit/api.test.ts` and the three `client*` specs)
- [x] Cleanup pass

## M13 — Release and the homelab

Specs: 21, 18

- [ ] Production deployment at the owner's domain with Uptime Kuma monitor and backups noted (Owner actions)
- [ ] README with screenshots from the demo, docs of spec 21, release notes; images published for both architectures
- [ ] `check-hygiene.sh --release` green: milestone and workflow files removed, spec in the present tense with every box ticked
- [ ] `v1.0.0` tagged
