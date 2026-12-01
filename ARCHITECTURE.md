# Feed: architecture

Feed is a self-hosted, single-owner journal of passing thoughts, kept for a lifetime: each thought a few words or a sketch, stamped with its moment and place, and the whole life of them one endless hand-made sketchbook. Two constraints outrank everything: it must be **fast and smooth always** (opening to a blinking cursor, writing and scrolling through decades never wait on the network or drop a frame), and it must look like **a cherished paper sketchbook**, not an app with a paper skin.

**This document describes what is built.** Feed is being built in milestones ([`docs/milestones.md`](docs/milestones.md)); the full design, including everything not built yet, is the specification in [`docs/spec/`](docs/spec/README.md). Today that is the workspace, the art toolkit and the chosen look, the deterministic seed archives, a design surface drawn on an invented ten-year archive, the container image, and the test and performance harness. The journal itself (data, sync, sign-in, capture) is not built yet. Each section here grows as a milestone ships.

The rules for changing the code are in [CLAUDE.md](CLAUDE.md); the commands in [docs/development.md](docs/development.md).

## Contents

- [The system at a glance](#the-system-at-a-glance)
- [Workspace](#workspace)
- [The art toolkit](#the-art-toolkit)
- [Baked art](#baked-art)
- [The look](#the-look)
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
 browser (phone or desktop)                    the container (one Next.js standalone server)
 ┌──────────────────────────────┐   HTTPS     ┌──────────────────────────────────────────┐
 │ static shell pages           │ ──────────▶ │ /             placeholder home            │
 │ /design: every screen on the │             │ /demo         the demo page               │
 │   demo archive, generated in │             │ /design/...   the design surface          │
 │   the browser a day at a time│             │ /api/v1/health liveness for Docker,       │
 │ baked paper tiles, 3 fonts   │             │               Dokploy and a monitor       │
 └──────────────────────────────┘             │ /data         volume (config, secret)     │
                                              └──────────────────────────────────────────┘
```

The design that the spec describes adds the owner's own Supabase (Postgres, auth, Realtime) behind the server, an IndexedDB mirror and outbox on the device, a sketch engine, and server jobs; none of those run yet.

**Tech stack:** TypeScript (strict), pnpm workspaces and Turborepo, Next.js (App Router, standalone output) with React, Node 24 in the image, Vitest, Playwright (Chromium, WebKit, Firefox), axe for accessibility, WebP for baked art, `woff2` fonts subset by a script.

## Workspace

Internal packages export TypeScript source and are compiled by Next; there is no per-package build.

| Path                                                                  | What it is today                                                                                                               |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `apps/web`                                                            | The Next.js app: the home and demo pages, the `/design` surface, the health endpoint                                           |
| `packages/paper`                                                      | The art toolkit: strokes, fills, paper and ink textures, lettering, stamps, ornaments, sky, maps, charts                       |
| `packages/shared`                                                     | Pure logic: the seeded random generator, the seed archives, time, the thought model, configuration, health                     |
| `packages/db`, `packages/local`, `packages/ink`, `packages/ui-tokens` | Typechecked, empty: the database, the on-device store, the sketch engine and the tokens arrive with their milestones           |
| `scripts/`                                                            | `bake.ts`, `fonts.ts`, `coast.ts`, `check-budgets.mjs`, `check-hygiene.sh`, `check-links.mjs`, the configuration doc generator |
| `tests/`                                                              | Every test                                                                                                                     |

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

## Seed archives and the demo

`packages/shared/src/seed/` generates invented archives from a seed and a last day: `small` (2 years) for end-to-end tests, `demo` (10 years, about 12,000 thoughts, written to read like a real person's decade) for the demo and the design, and `large` (40 years, 200,000 thoughts) for performance. Text comes from an invented corpus and templated variety, never from real people's writing. The invented life is lived in three homes in turn (Portland, Edinburgh, Kyoto) with trips elsewhere, so archives cross time zones and clock changes.

**An archive is a pure function of its specification, and so is each day**: `generateDay(spec, date)` returns one page without building the rest. That is what lets the browser open a ten-year archive without a long task: `apps/web/lib/demo/archive.ts` generates days on demand, a few months per task (about ten milliseconds of work each), so the main thread is never held, and never keeps the whole archive. `tests/support/seed.ts` is the command line (`pnpm dev:seed`).

## The web app today

- `/` is a placeholder; `/demo` the demo page.
- `/design` and `/design/[screen]`: every screen of the chosen look (the feed on a phone and a desk, a year's title page, the composer and the stamp moment, a sketch in progress, search results, the places map, a year book, the lock screen, the night feed) drawn on the demo archive in memory, plus the specimen of every toolkit primitive. It is where the look is reviewed, and what the visual and performance tests measure.
- `/api/v1/health` answers `{ status, mode, checks }`: `ok` when every check passes, `degraded` when any fails, so an uptime monitor can watch for the word. `mode` is `demo` when the instance serves only the demo.
- **Demo-only mode** (`FEED_DEMO_ONLY=true`) sends every page to the demo. It is what preview deployments run, so a preview can never touch a real journal. The value is read through a computed key at run time, so the build can't inline it.

## Configuration

`packages/shared/src/configuration.ts` is **the one list** of every environment variable the server reads, with what each does and what happens when it is unset. `docs/configuration.md` is generated from it (`pnpm docs:config`; CI fails when the committed file differs), and `.env.example` and the compose file are checked against it by a unit test. No variable is required: the image starts with none.

## Performance budgets

`budgets.json` holds every budget of spec 17, and they are law: never raised to make a change pass.

- **Bundles** (checked by `pnpm budgets` after a build): initial JavaScript ≤ 150 KB on `/` and ≤ 190 KB elsewhere, critical CSS and fonts ≤ 90 KB, baked art ≤ 600 KB; code that must load later (the Supabase client, zod) may not appear in initial JavaScript at all, which the checker finds by strings only that code contains.
- **Timing and frames** (checked by `tests/perf`): time to cursor ≤ 400 ms cold with the processor slowed 4×, scroll frames p95 ≤ 8.3 ms and never over 16.7 ms, no blank frames, no long task over 50 ms, no layout shift. The design was measured against these before it was chosen, and the numbers go to `tests/test-results/perf-design.json`.

## Infrastructure and deployment

**The image** (`Dockerfile`): the JavaScript is the same for every architecture, so it is built once on the build machine (`--platform=$BUILDPLATFORM`), and only the runtime stage is made per architecture. Two targets: `lite`, and `full` (the default), which will add the on-device embedding model; today they are the same. The runtime is `node:24-bookworm-slim`, runs as `node`, exposes 3000, keeps its state in a `/data` volume, and has a `HEALTHCHECK` on the health endpoint. Images are built for `amd64` and `arm64`.

**Running it**: `docker compose up --build`, or any host with a volume at `/data` and HTTPS in front of port 3000. Serverless platforms are not supported, because the configuration lives on disk and background jobs run in the server. The owner runs it on Dokploy, with previews in demo-only mode (spec 18).

## Testing and CI

All tests are in `tests/`.

| Layer           | Where                              | What it proves                                                                                                                                                                                      |
| --------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit            | `tests/unit/*.test.ts` (Vitest)    | The toolkit is deterministic and shaped right; the bake reproduces; seeds are deterministic; configuration and its doc agree; health; hygiene rules; the art rules of the chosen look               |
| Build           | `tests/build/*.test.ts`            | Assertions over the build output (static shells)                                                                                                                                                    |
| End to end      | `tests/e2e/*.spec.ts` (Playwright) | The shell, the design surface, demo-only mode and health, in five projects: WebKit iPhone and iPad, Chromium phone and desktop, Firefox                                                             |
| Invariants      | `tests/e2e/support/invariants.ts`  | After **every** e2e test: no console errors, no third-party requests, no accessibility violations (axe), and in Chromium no long task and no layout shift; a meta-test proves a bad page fails each |
| Performance     | `tests/perf/*.spec.ts`             | Time to cursor and scroll frames against `budgets.json`                                                                                                                                             |
| Visual, offline | `tests/layers.config.ts` projects  | Arrive with their milestones (the stages run and pass with no tests until then)                                                                                                                     |
| Image           | `tests/image/smoke.sh`             | Each image, for each architecture, runs as non-root, passes its own health check, serves health, keeps `/data` across a restart, and in demo-only mode sends every page to the demo                 |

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

The milestones, in order (details in [`docs/milestones.md`](docs/milestones.md)): the design system, the feed shell and the full performance harness on a 200,000-thought archive; then data, sign-in and the lock screen on the owner's Supabase; then the local-first store and sync; then capture and the feed, sketching, place, weather and sky, search, the almanac, sparks and meaning; then a performance pass on a real iPhone and the release. This document gains a section for each as it ships.

## Glossary

- **Thought**: one entry, a few words or a sketch, stamped with its moment and place.
- **Stamp**: the inked date, time and place under a thought.
- **Stock**: a kind of paper (watercolour, dot grid, kraft, black, …), baked as a seamless tile.
- **Tool**: the roughness, bowing, passes and overshoot of a drawn stroke.
- **Bake**: generating pixel art at build time into committed files.
- **Seed archive**: an invented journal generated from a seed (`small`, `demo`, `large`).
- **Demo-only mode**: an instance that serves nothing but the demo archive.
