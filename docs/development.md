# Development

How to run Feed locally, change it and check the change. What is built is explained in [ARCHITECTURE.md](../ARCHITECTURE.md), the rules in [CLAUDE.md](../CLAUDE.md), and the full design in [the spec](spec/README.md).

## Setup

Node 24 (with Corepack, which provides the pinned pnpm), and Docker for the image.

```bash
corepack enable
pnpm install
git config core.hooksPath .githooks   # format, lint, typecheck and hygiene before every push
pnpm dev                              # http://localhost:3000; the feed at /demo, the design at /design and /design/press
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
| `standards run image`                             | Builds both images and asks them what `tests/image.toml` says (needs Docker)                                                                                                  |
| `pnpm bake` / `bake:check`                        | Regenerate the baked art after changing `packages/paper`; check it is current                                                                                                 |
| `pnpm fonts`                                      | Re-subset the self-hosted fonts to the characters Feed sets, and rewrite the reading face's character widths (`pnpm metrics`)                                                 |
| `pnpm places <folder>`                            | Remake the list of places the device names spots from (`apps/web/public/geo/places.bin`) out of GeoNames' `cities500.txt`, `admin1CodesASCII.txt` and `countryInfo.txt`       |
| `pnpm tokens`                                     | Regenerate the CSS variables from `tokens.json` and `papers.json` in `packages/ui-tokens`                                                                                     |
| `pnpm docs:config`                                | Regenerate `docs/configuration.md` from `packages/shared/src/configuration.ts`                                                                                                |
| `pnpm screenshots`                                | Screenshots of the design screens                                                                                                                                             |

For the browser suites, install the browsers once: `pnpm exec playwright install chromium webkit firefox`.

## CI

CI is [prabhask5/standards](https://github.com/prabhask5/standards), which finds the tests by itself. [`tests/ci.toml`](../tests/ci.toml) says only what it cannot see: which suites need the local stack, a build or the model. What each layer proves is in [spec 19](spec/19-testing-ci.md). With its command [installed](https://github.com/prabhask5/standards#on-your-computer):

| Command                | What it does                                                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `standards suites`     | What is tested                                                                                                                                  |
| `standards check`      | Format, lint, types and the tests your change can affect. The pre-push hook runs it before every push; skip it once with `git push --no-verify` |
| `standards run visual` | One suite as CI runs it: the build and the stack on its own                                                                                     |
| `standards wait`       | After a push: every failure, as soon as it is known                                                                                             |

## Visual baselines

`pnpm test:visual` compares every screen with its baseline in `tests/visual/baselines/`. Baselines are drawn on Linux, by CI, so a run on another system will not match them exactly.

When a screen is added or its look changes on purpose:

1. Delete its baselines and push. The `visual` suite fails, and leaves `<name>-actual.png` of every screen as it drew it in the artifact `standards-job-visual`, under `traces/`. Commit those as the baselines and push. (Use these, not the file Playwright writes in the baseline's place: that one is not always pixel for pixel what it draws when it compares.)
2. Show before and after in the pull request.

## Making a change

Follow CLAUDE.md §3: read the spec section, write the test first, run the quick checks, and open one focused pull request. Update this page when a command is added, and ARCHITECTURE.md when something ships or how it works changes. Merge (squash) when `ci / required` is green.
