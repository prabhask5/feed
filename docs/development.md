# Development

How to run Feed locally, change it and check the change. What is built is explained in [ARCHITECTURE.md](../ARCHITECTURE.md), the rules in [CLAUDE.md](../CLAUDE.md), and the full design in [the spec](spec/README.md). This page lists only commands that exist today; it grows with each milestone.

## Setup

Node 24 (with Corepack, which provides the pinned pnpm), and Docker for the image.

```bash
corepack enable
pnpm install
git config core.hooksPath .githooks   # format, lint, typecheck and hygiene before every push
pnpm dev                              # http://localhost:3000; the feed at /demo, the design at /design
```

The database tests and the e2e suite need the local stack: `pnpm stack:up` starts a small Supabase-compatible stack from `dev/supabase` (Postgres on 24422, the gateway on 24421), and `pnpm stack:down` stops it and deletes its data.

## Commands

| Command                                           | What it does                                                                                                                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                        | The app on :3000                                                                                                                                                              |
| `pnpm dev:seed`                                   | Writes an invented archive (`small`, `demo` or `large`) from the seed generator                                                                                               |
| `pnpm build`                                      | The production build (Next.js standalone)                                                                                                                                     |
| `pnpm budgets`                                    | The bundle budgets in `budgets.json`, after a build                                                                                                                           |
| `pnpm format` / `format:check`                    | Prettier: rewrite, or only check                                                                                                                                              |
| `pnpm lint` / `pnpm typecheck` / `pnpm knip`      | ESLint, types (apps, packages, tests, scripts), unused code and dependencies                                                                                                  |
| `pnpm hygiene`                                    | `scripts/check-hygiene.sh` (add `--release` for the end state)                                                                                                                |
| `pnpm links`                                      | The relative links in the Markdown files resolve                                                                                                                              |
| `pnpm test`                                       | Unit tests                                                                                                                                                                    |
| `pnpm stack:up` / `stack:down`                    | The local Supabase-compatible stack ([`dev/README.md`](../dev/README.md))                                                                                                     |
| `pnpm test:db`                                    | The SQL tests, against the stack                                                                                                                                              |
| `pnpm model`                                      | Fetch the embedding model (23 MB) named by `apps/web/model/model.json`, checked against its sums. With it, the e2e server has meaning; without it, it is as the lite image is |
| `pnpm test:model`                                 | The model itself: recall on the labelled fixture, and its speed at half the processor (needs `pnpm model`)                                                                    |
| `pnpm model:bench <folder>…`                      | Compare embedding models on the fixture                                                                                                                                       |
| `pnpm db:bundle`                                  | Re-embed `packages/db/migrations/*.sql` after adding a migration                                                                                                              |
| `pnpm test:build`                                 | Assertions over the build output (after `pnpm build`)                                                                                                                         |
| `pnpm test:e2e [--project=<name>]`                | Playwright against the standalone build (after `pnpm build`)                                                                                                                  |
| `pnpm test:perf` / `test:visual` / `test:offline` | The layers of `tests/layers.config.ts`, against the build                                                                                                                     |
| `pnpm test:soak`                                  | Twenty minutes of use in one page, with the heap weighed each minute (needs the stack; `FEED_SOAK_MINUTES=3` for a short one)                                                 |
| `pnpm perf`                                       | The performance harness, then its numbers as a table against `budgets.json`                                                                                                   |
| `pnpm test:image`                                 | Builds the full image and runs `tests/image/smoke.sh` (needs Docker)                                                                                                          |
| `pnpm bake` / `bake:check`                        | Regenerate the baked art after changing `packages/paper`; check it is current                                                                                                 |
| `pnpm fonts`                                      | Re-subset the self-hosted fonts to the characters Feed sets, and rewrite the reading face's character widths (`pnpm metrics`)                                                 |
| `pnpm places <folder>`                            | Remake the list of places the device names spots from (`apps/web/public/geo/places.bin`) out of GeoNames' `cities500.txt`, `admin1CodesASCII.txt` and `countryInfo.txt`       |
| `pnpm tokens`                                     | Regenerate the CSS variables from `packages/ui-tokens/tokens.json`                                                                                                            |
| `pnpm docs:config`                                | Regenerate `docs/configuration.md` from `packages/shared/src/configuration.ts`                                                                                                |
| `pnpm screenshots`                                | Screenshots of the design screens                                                                                                                                             |

For the browser suites, install the browsers once: `pnpm exec playwright install chromium webkit firefox`.

## CI

CI is the shared pipeline ([prabhask5/standards](https://github.com/prabhask5/standards)); this repository's stages are in [`tests/ci.toml`](../tests/ci.toml), and what each layer proves is in [spec 19](spec/19-testing-ci.md):

| Stage    | Runs                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------- |
| `static` | format, lint, typecheck, knip, links, hygiene, the configuration doc, the baked art, the token CSS            |
| `unit`   | `pnpm test`                                                                                                   |
| `db`     | starts the stack, then `pnpm test:db`                                                                         |
| `model`  | `pnpm model`, then `pnpm test:model`                                                                          |
| `build`  | build, build assertions, budgets, and an archive of the build for the browser stages                          |
| `e2e`    | starts the stack; one job per Playwright project, read from `tests/playwright.config.ts`                      |
| `layers` | perf; and, with the stack started, visual (the journal's own screens are drawn on it), sync, offline and soak |
| `images` | both targets for both architectures (arm64 under QEMU), each run by `tests/image/smoke.sh`                    |

Every test file must be covered by a stage, or the pipeline's sync check fails. The pre-push hook runs the `[quick]` list; skip it once with `git push --no-verify`.

## Visual baselines

`pnpm test:visual` compares every screen with its baseline in `tests/visual/baselines/`. Baselines are drawn on Linux, by CI, so a run on another system will not match them exactly.

When a screen is added or its look changes on purpose:

1. Delete its baselines and push. The `layers (visual)` job fails, and its `visual-results` artifact holds `tests/visual/baselines/` as that run drew them. Commit those and push.
2. If the job fails again on the new baselines, take each `<name>-actual.png` from the artifact's `test-results/` as the baseline instead. The image Playwright writes for a missing baseline is not always pixel for pixel what it draws when it compares (text came out a little heavier), and the comparing run is the one that must match.
3. Show before and after in the pull request.

## Making a change

Follow CLAUDE.md §3: read the spec section, write the test first, run the quick checks, and open one focused pull request. Update this page when a command is added, and ARCHITECTURE.md when something ships or how it works changes. Merge (squash) when `ci / required` is green.
