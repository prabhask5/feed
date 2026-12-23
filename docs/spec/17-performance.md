# 17 — Performance

Design only matters if everything is as smooth and fast as possible. Speed is pillar 1: it outranks the art. Every budget here is in `budgets.json`, measured in CI, and a regression fails the `required` check.

## Budgets

| Area                                                                                                                         | Budget                                                                                                                       | Measured by                            |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Initial JS on `/` (gzip)                                                                                                     | ≤ 160 KB, no Supabase client, no zod, no drawing engine, no charts                                                           | `check-budgets.mjs` after build        |
| Initial JS on other routes                                                                                                   | ≤ 190 KB                                                                                                                     | same                                   |
| Critical CSS + fonts on first paint                                                                                          | ≤ 90 KB (three font subsets, one paper tile)                                                                                 | same                                   |
| Baked art set (precached after launch)                                                                                       | ≤ 600 KB; geocoder data ≤ 2.5 MB; map tiles first tier ≤ 400 KB                                                              | same                                   |
| Time to cursor (cold, unlocked)                                                                                              | ≤ 400 ms on the WebKit iPhone CI profile (CPU throttled ×4)                                                                  | Playwright trace                       |
| Time to cursor (warm)                                                                                                        | ≤ 100 ms                                                                                                                     | Playwright trace                       |
| Time to cursor on the journal's page (signed in, the lock open, a draft to put back), first visit and launch from the device | ≤ 400 ms, processor slowed ×4                                                                                                | `tests/perf/journal.spec.ts`           |
| Unlock (the passcode checked on the device)                                                                                  | ≤ 250 ms, in a worker: no main-thread task over the long-task budget                                                         | `tests/perf/lock.spec.ts`              |
| First sync: today's page on a device with nothing on it, 200,000 thoughts on the server                                      | ≤ 1,000 ms from opening the page, and no long task while the rest streams in                                                 | `tests/perf/sync.spec.ts`              |
| Export of 200,000 thoughts as one zip                                                                                        | ≤ 60 s, in a worker, and no long task                                                                                        | `tests/perf/sync.spec.ts`              |
| The constellation, 200,000 points, moved and brought closer                                                                  | Frames within the scroll budgets, no long task                                                                               | `tests/perf/constellation.spec.ts`     |
| Twenty minutes of mixed use in one page                                                                                      | The heap, weighed after a collection each minute, grows by ≤ 10 MB between the first quarter and the last                    | `tests/soak/soak.spec.ts`              |
| Stamp → composer ready                                                                                                       | ≤ 100 ms; thought durable in IndexedDB ≤ 50 ms                                                                               | Playwright + instrumented marks        |
| Feed scroll                                                                                                                  | p95 frame ≤ 8.3 ms (120 Hz) / no frame over 16.7 ms on a 10 s fling through the 200,000 seed; zero blank frames              | Chromium trace + WebKit frame sampling |
| Long tasks                                                                                                                   | None over 50 ms on the main thread once a page has loaded, in any e2e test; none over 16 ms during scroll, typing or drawing | Long-task observer in every e2e test   |
| Search as you type                                                                                                           | ≤ 50 ms per keystroke at 200,000 thoughts                                                                                    | `tests/perf/search.spec.ts`            |
| Almanac year                                                                                                                 | ≤ 150 ms to first chart from cache; ≤ 800 ms full recompute in the worker                                                    | worker timing                          |
| First sync, today's page                                                                                                     | ≤ 1 s with 200,000 thoughts on the server                                                                                    | e2e with the large seed                |
| Memory                                                                                                                       | JS heap ≤ 150 MB after scrolling 10 years of the large seed; flat over a 20-minute soak                                      | Chromium heap snapshots                |
| CLS                                                                                                                          | 0                                                                                                                            | Playwright trace                       |
| Sketch input latency                                                                                                         | ≤ 1 frame                                                                                                                    | `tests/perf/sketch.spec.ts`            |

The framework sets the floor of two of these. An empty page of Next.js 16.4 with React 19.3 downloads 131.5 KB of JavaScript (gzip), so the initial-JS budgets leave about 20 KB on `/` and 60 KB elsewhere for Feed's own code. Starting that runtime on a cold load is one main-thread task of 50 to 60 ms on a fast laptop, before the `load` event; it is bounded by the time-to-cursor budget, and long tasks are counted from the end of `load`.

## How the harness measures

`tests/perf` runs in Chromium against the production build on the large archive (`/demo?archive=large`), and `pnpm perf` prints the result against `budgets.json`.

- **Time to cursor** is the first frame in which the composer has the cursor, with the processor slowed four times: on a first visit, and on a launch with the network off and everything on the device, which is what opening the Home Screen app is. Coming back to an app still in memory is measured on the phone.
- **Frames** are timed with the frame rate uncapped, so the time between two frames is what a frame cost. A page at rest is still given a frame at the browser's idle beat (18.7 ms here); intervals within 2.5 ms of that beat are beats, not frames, and are left out.
- **A blank frame** is one in which the rows in the page do not cover the window.
- The clock is not faked in these tests: a faked clock runs animation frames from timers.

## Techniques required

- **Static shells + precache** so the first paint never waits on the server; the composer is in the shell.
- **Lazy everything else**: Supabase client, sync worker, query worker, drawing engine, charts, map, meaning UI load after the cursor is ready, on idle or first use.
- **Virtualized feed** with off-main-thread height computation (text measurement by a pre-computed font metrics table so heights are known without layout), persisted height cache, generous overscan.
- **Workers** for sync, search, statistics, sketch encoding, import/export (spec 02).
- **Art is cooked, not simmered** (spec 03): baked tiles, memoized geometry, no live filters in scrolling views, only `transform`/`opacity` animation.
- **IndexedDB access in batches** and with indexes; no per-thought transactions on bulk paths.
- **`content-visibility: auto`** and containment on page sections; images and SVGs sized explicitly.
- **React discipline**: stable props for list rows, memoized rows keyed by `(id, revision, theme, width)`, no context that re-renders the list on every keystroke.

## Real devices

CI measures on throttled desktop browsers. The owner's iPhone is the real target: time to cursor, scroll frame times (Safari Web Inspector timelines) and search latency on a real iPhone with the large seed belong in ARCHITECTURE.md § Outside programs when they are measured, and any miss is a bug.

## Acceptance criteria

- [x] Every budget above is measured in CI and fails the `required` check when exceeded. (bundles: `pnpm budgets` in `build`; time to cursor and the first sync: `tests/perf/journal.spec.ts`, `sync.spec.ts` (`layers (sync)`); frames, blank frames, long tasks, layout shift, heap: `tests/perf/feed.spec.ts`; search, almanac, sketch, constellation: their own files in `tests/perf` (`layers (perf)`); the soak: `layers (soak)`; long tasks and layout shift on every screen: the e2e invariants)
- [x] A `pnpm perf` command reproduces the measurements locally and prints a table against `budgets.json`. (`scripts/perf-table.mjs`; `tests/perf/feed.spec.ts`)
- [x] The owner's own pass through the app on a real iPhone, December 2026. No timings were written down from it: ARCHITECTURE.md § Outside programs still lists what has not been measured on a device.
