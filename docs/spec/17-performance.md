# 17 — Performance

Design only matters if everything is as smooth and fast as possible. Speed is pillar 1: it outranks the art. Every budget here is in `budgets.json`, measured in CI, and a budget is never raised to pass.

## Budgets

| Area                                                                                                        | Budget                                                                                                | Measured by                                          |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| JavaScript of the first page (gzip)                                                                         | ≤ 160 KB, with no Supabase client and no zod in it                                                    | `scripts/check-budgets.mjs`, after a build           |
| JavaScript of any other page                                                                                | ≤ 190 KB                                                                                              | same                                                 |
| Styles and fonts before the first paint                                                                     | ≤ 90 KB                                                                                               | same                                                 |
| The list of places                                                                                          | ≤ 2.5 MB, fetched when place is first used                                                            | same                                                 |
| From the icon to a cursor, signed in, with a draft to put back: a first visit, and a launch from the device | ≤ 400 ms, processor slowed ×4                                                                         | `tests/perf/journal.spec.ts`                         |
| The same, coming back to it                                                                                 | ≤ 100 ms                                                                                              | same                                                 |
| Print it → the next page has the cursor                                                                     | ≤ 100 ms                                                                                              | same                                                 |
| Print it → the thought is kept on the device                                                                | ≤ 50 ms                                                                                               | same                                                 |
| The passcode checked on the device                                                                          | ≤ 250 ms, in a worker                                                                                 | `tests/perf/demo.spec.ts`                            |
| A letter typed in search → its answer, on 200,000 thoughts                                                  | ≤ 50 ms                                                                                               | same                                                 |
| A fling through ten years of papers, and through the papers of 200,000 thoughts                             | 95 of 100 frames ≤ 8.3 ms (120 Hz), none over 16.7 ms, none with a gap in it                          | `tests/perf/demo.spec.ts`, `tests/perf/sync.spec.ts` |
| Every movement from one sheet to another                                                                    | 95 of 100 frames ≤ 16.7 ms                                                                            | `tests/perf/demo.spec.ts`                            |
| Long tasks                                                                                                  | None over 50 ms once the page has loaded, in any browser test                                         | the invariants of every e2e test (spec 19)           |
| Layout shift                                                                                                | 0                                                                                                     | same                                                 |
| First sync: today's paper on a device with nothing on it, 200,000 thoughts on the server                    | ≤ 1 s from opening the page                                                                           | `tests/perf/sync.spec.ts`                            |
| Export of 200,000 thoughts                                                                                  | ≤ 60 s, in a worker                                                                                   | same                                                 |
| Memory after scrolling ten years                                                                            | ≤ 150 MB of JavaScript heap                                                                           | `tests/perf/demo.spec.ts`                            |
| Twenty minutes of mixed use in one page                                                                     | The heap, weighed after a collection each minute, grows by ≤ 10 MB from the first quarter to the last | `tests/soak/soak.spec.ts`                            |

The framework sets the floor of the first: an empty page of Next.js 16.4 with React 19.3 downloads 131.5 KB of JavaScript (gzip), which leaves under 30 KB for the blank page, its printing and what brings in the rest. Starting that runtime on a cold load is one task of 50 to 60 ms on a fast laptop, before the `load` event; it is held by the time to the cursor, and long tasks are counted from the end of `load`.

## How it is made quick

- **The blank page is in the HTML.** A short script in it puts on the day and gives the field the cursor, before any of the app has been read (spec 08).
- **Everything else comes later**: the other sheets, sync, search, the counts and places are chunks and workers fetched once the page is at rest, or when first needed.
- **Whatever grows with the journal is in a worker** (spec 02), and is counted once: after that only what has changed is (the index, a day's count, a year's crossword).
- **Only `transform`, `opacity` and `clip-path` move**, on a copy in a layer of its own (spec 23). A size is read once, before a movement, and never during one.
- **A list keeps its room.** Each month of papers has its height from the start; only the months near the window have their papers in the page.
- **Pictures are drawn once**, on a canvas, and are a picture from then on.
- **IndexedDB is read by index and in batches**; no path that reads many thoughts opens a transaction for each.

## How it is measured

`tests/perf` runs in Chromium against the production build. `pnpm perf` runs all of it (with a soak of five minutes) and prints a table against `budgets.json`. On pull requests the bundles, long tasks and layout shift are held; what measures frames, times and memory runs on `main` and every night, since it says little on a machine that changes from run to run.

- **Time to the cursor** is the first frame in which the field has the cursor. Launching is done with the network off and everything on the device, which is what opening the Home Screen app is.
- **Frames** are timed with the frame rate uncapped, so the time between two frames is what a frame cost. A page at rest is still given a frame at the browser's idle beat (18.7 ms here); intervals within 2.5 ms of that beat are beats, not frames, and are left out.
- **A gap** is a frame in which the papers in the page do not cover the window.
- The clock is not faked in these tests: a faked clock runs animation frames from timers.

## Real devices

CI measures on throttled desktop browsers. The owner's iPhone is the real target: what is measured there belongs in ARCHITECTURE.md § Outside programs, and any miss is a bug.

## Acceptance criteria

- [x] Every budget above is measured, and fails its suite when it is exceeded. (`tests/perf/demo.spec.ts`, `journal.spec.ts`, `sync.spec.ts`; `tests/soak/soak.spec.ts`; `tests/e2e/support/invariants.ts`; `pnpm budgets`)
- [x] `pnpm perf` does the same here and prints a table against `budgets.json`. (`scripts/perf-table.mjs`)
- [x] The harness itself sees a slow frame, a gap and a long task. (`tests/unit/perf-harness.test.ts`)
