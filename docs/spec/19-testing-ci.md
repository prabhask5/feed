# 19 — Testing and CI

All tests live in `tests/` (CI fails on a test file anywhere else), found by glob.

## Layers

| Layer           | Tool                              | Covers                                                                                                                                                                                 |
| --------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit`    | Vitest                            | The shared logic (how a day is laid out, the back page, search, time zones, the sky, import and export), the device's store and sync (with fake-indexeddb), papers, pictures and type  |
| `tests/build`   | Vitest                            | What `pnpm build` made: the page is a static shell, with nothing written in it                                                                                                         |
| `tests/db`      | Vitest + the local Supabase stack | Migrations, also from the version before; row level security; operations; `seq` under concurrency; jobs; TypeScript and SQL agreeing                                                   |
| `tests/e2e`     | Playwright                        | Every feature, against the standalone build and the local stack, in WebKit on an iPhone (the primary one), Chromium on an iPhone, Chromium and Firefox on a desktop, WebKit on an iPad |
| `tests/board`   | Playwright                        | The app beside its approved design: every screen and every movement                                                                                                                    |
| `tests/perf`    | Playwright, Chromium              | The budgets of spec 17                                                                                                                                                                 |
| `tests/soak`    | Playwright, Chromium              | Twenty minutes of use in one page                                                                                                                                                      |
| `tests/offline` | Playwright, WebKit                | The whole app with no signal, after one launch with it                                                                                                                                 |
| `image.toml`    | Docker, by standards              | The image run the way a host runs it (`tests/image.toml`)                                                                                                                              |

## The app beside its design

The Edition was designed as a working prototype. It is in `tests/board/approved`, and changes only when the design does. `tests/board` opens it and the app side by side in the same browser, at the same moment, with the same thoughts, and compares what they draw:

- **Screens** (`screens.spec.ts`): each screen in each state it was drawn in, by day and by night, and a paper of each day of the week. At most one picture element in two hundred may differ.
- **Movements** (`motions.spec.ts`): both pages run on a clock of the test's own (`support/clock.ts`). The same thing is pressed in both, the clock is moved a step at a time, and every frame is compared. At most one in a hundred may differ in any frame. A movement that is allowed more says why beside its number.

Because both are drawn by the same browser on the same machine, nothing but the app can make them differ, and there are no pictures to keep. Where the app differs on purpose, what differs is made the same in the approved copy by the test, in a line that says why.

**Changing the look** means changing the approved copy: it is a design change, shown in the pull request, and needs the maintainer's approval.

## Invariants

Every e2e test ends by checking whatever is on screen (`tests/e2e/support/invariants.ts`): no error in the console, no request to a third party, no accessibility violation (axe, without its rule against a page that cannot be zoomed: Feed has one size, spec 16), and, in Chromium, the only one that can tell, no task over 50 ms after the page has loaded and no layout shift. A shift is excused only by a real input event in the half second before it. The API refusing a caller (400, 401, 403, 423, 429) is an answer the page shows and not an error; so is a request that fails while the test has the network off, or that is cut off by the page being left. Traces are recorded only on a retry: the recorder runs inside the page and makes long tasks of its own.

Each test calls from an address of its own (`X-Forwarded-For`), because the API's limits are by address. The journal's configuration is in `tests/.tmp/journal`, which the specs empty and set up again (`tests/support/journal.ts`). The device's side of sync is also tested without a database, against a server in memory that keeps the real one's rules (`tests/support/fake-server.ts`); the SQL tests hold the real one to them.

## Services that are not Feed's

No test asks a real one: the servers under test are given addresses where nobody answers for the geocoder and the weather. `dev/stand-ins` stands in for those and for the owner's Supabase, and fails on request (ARCHITECTURE.md § Testing and CI).

## Invented journals

The generator is in `packages/shared/src/seed/` (it also makes the demo) and `tests/support/seed.ts` is its command line (`pnpm dev:seed`, which also fills a Feed on the local stack with `--into`): `small` (2 years, about 1,500 thoughts), `demo` (10 years, about 12,000), `large` (40 years, 200,000 thoughts, several time zones and clock changes, drawings, replies, edits). The words are invented, never real people's writing. A journal is a pure function of its specification, and so is each of its days (`generateDay`), which is how the demo opens on today without making ten years first. `demo` has three thoughts on its last day and one on the day before, whatever the date (`lastDays`), because the demo opens on the one and a journey empties the other. The invented life is lived in three homes in turn, with trips between.

## CI

CI is [prabhask5/standards](https://github.com/prabhask5/standards), called by `.github/workflows/ci.yml` on pull requests, on pushes to `main` and every night. It finds the unit tests, format, lint, types, unused code, links, hygiene and the image by itself; `tests/ci.toml` declares the rest. `perf` and `sync-perf` run before a merge too where the change can matter to them, and `soak`, one test of twenty minutes, at night only. A test file no suite runs fails the build, and **`ci / required`** is the only check the ruleset needs. A test that fails runs once more by itself; one that then passes is reported as flaky. `.githooks/pre-push` runs `standards check` before a push.

Never make CI green by weakening a test, the comparison with the design, or a budget.

## Acceptance criteria

- [x] Every layer above exists and runs in CI; `ci / required` holds them together. (`tests/ci.toml`; standards fails a test file no suite runs)
- [x] Every screen and movement is compared with the approved design, on a phone and a computer. (`tests/board/screens.spec.ts`, `tests/board/motions.spec.ts`)
- [x] Invented journals are deterministic, and the large one has the shape it should. (`tests/unit/seed.test.ts`)
- [x] The invariants run after every e2e test, and a bad page fails each of them. (`tests/e2e/invariants.spec.ts`)
