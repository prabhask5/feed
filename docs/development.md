# Development

How to run Feed locally, change it and check the change. How it works is explained in [ARCHITECTURE.md](../ARCHITECTURE.md), how a change goes and the rules in [CONTRIBUTING.md](../CONTRIBUTING.md), and how it must behave in [the spec](spec/README.md).

## Setup

You need Node 24 or newer, pnpm 12 and Docker.

```bash
npm install --global pnpm@12          # or `corepack enable`, where Node still has it
git clone https://github.com/prabhask5/feed.git && cd feed
pnpm install
pnpm dev                              # http://localhost:3000
```

An older pnpm that is already there should be updated first. It would fetch version 12 by itself, but Turborepo cannot start what it fetches ("Exec format error").

**The demo needs nothing else**: <http://localhost:3000/demo> is the whole app on invented thoughts.

**A journal needs a Supabase.** `pnpm stack:up` starts a small compatible stack from `dev/supabase` (the gateway on 24421, Postgres on 24422), and `pnpm stack:down` stops it and deletes its data. Open <http://localhost:3000>, which leads to setup, and give it the values in [`dev/supabase/dev.env`](../dev/supabase/dev.env): `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`. What setup saves is in `apps/web/.data`; delete that folder and run `pnpm stack:down` to begin again.

**Places and weather** come from two services on the internet, and only once they are switched on. Their stand-in answers with invented ones, and fails in the ways the real ones do:

```bash
node tests/fakes/outside.ts 4090
FEED_GEOCODER_URL=http://127.0.0.1:4090 \
FEED_WEATHER_URL=http://127.0.0.1:4090/forecast \
FEED_WEATHER_ARCHIVE_URL=http://127.0.0.1:4090/archive pnpm dev
curl -X POST 'http://127.0.0.1:4090/fail?how=busy'     # busy, broken, half, slow, or nothing: well again
```

They are asked a minute after the app has started, and then every hour.

**The browser tests** want their browsers once: `pnpm exec playwright install chromium webkit firefox` (with `--with-deps` on Linux). They run against the production build, so `pnpm build` comes first. The database tests, and most of the browser tests, need the stack.

## Commands

| Command                                         | What it does                                                                                                                                                            |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                      | The app on :3000                                                                                                                                                        |
| `pnpm dev:seed`                                 | Writes an invented archive (`small` or `demo`, or any size with `--years` and `--per-day`) from the seed generator                                                      |
| `pnpm build`                                    | The production build (Next.js standalone)                                                                                                                               |
| `pnpm budgets`                                  | The bundle budgets in `budgets.json`, after a build                                                                                                                     |
| `pnpm format` / `format:check`                  | Prettier: rewrite, or only check                                                                                                                                        |
| `pnpm lint` / `pnpm typecheck` / `pnpm knip`    | ESLint, types (apps, packages, tests, scripts), unused code and dependencies                                                                                            |
| `pnpm test`                                     | Unit tests                                                                                                                                                              |
| `pnpm stack:up` / `stack:down`                  | The local Supabase-compatible stack ([`dev/README.md`](../dev/README.md))                                                                                               |
| `pnpm test:db`                                  | The SQL tests, against the stack                                                                                                                                        |
| `pnpm db:bundle`                                | Re-embed `packages/db/migrations/*.sql` after adding a migration                                                                                                        |
| `pnpm test:build`                               | Assertions over the build output (after `pnpm build`)                                                                                                                   |
| `pnpm test:e2e [--project=<name>]`              | Playwright against the standalone build (after `pnpm build`)                                                                                                            |
| `pnpm test:board`                               | The app beside its approved design: every screen and every frame of every movement (needs the stack)                                                                    |
| `pnpm test:perf` / `test:sync` / `test:offline` | Speed on the demo; speed of the journal and a first sync of 200,000 thoughts (needs the stack); the app with no signal (needs the stack)                                |
| `pnpm test:soak`                                | Twenty minutes of use in one page, with the heap weighed each minute (needs the stack; `FEED_SOAK_MINUTES=3` for a short one)                                           |
| `pnpm perf`                                     | All that measures speed, then its numbers as a table against `budgets.json`                                                                                             |
| `pnpm fonts`                                    | Cut the typefaces down to the characters Feed sets                                                                                                                      |
| `pnpm icons`                                    | Draw the icons (from `scripts/icon/`) and the launch images again                                                                                                       |
| `pnpm places <folder>`                          | Remake the list of places the device names spots from (`apps/web/public/geo/places.bin`) out of GeoNames' `cities500.txt`, `admin1CodesASCII.txt` and `countryInfo.txt` |
| `pnpm tokens`                                   | Write `css/papers.css` anew from `papers.json` in `packages/ui-tokens`                                                                                                  |
| `pnpm docs:config`                              | Regenerate `docs/configuration.md` from `packages/shared/src/configuration.ts`                                                                                          |
| `node scripts/live-check.mjs`                   | Looks at a Feed that is running, from outside ([deploy.md](deploy.md#looking-at-it-from-outside))                                                                       |
| `pnpm demo:lengths http://localhost:3000 6 7`   | Measure how long the moments of these journeys take, after one has changed (as long as they play; all of them without numbers)                                          |
| `pnpm screenshots`                              | Take the README's pictures again, on the demo (after `pnpm build`)                                                                                                      |

## CI

Every pull request is checked on GitHub, and `ci / required` has to be green. The checks are run by [prabhask5/standards](https://github.com/prabhask5/standards), which finds the tests by itself; [`tests/ci.toml`](../tests/ci.toml) says only what it cannot see: which suites need the local stack or a build. What each layer proves is in [spec 19](spec/19-testing-ci.md).

You do not need it to contribute: everything it runs is a command above, but for the check of the image. With its command [installed](https://github.com/prabhask5/standards#on-your-computer) you get what CI does, on your own machine:

| Command                               | What it does                                                             |
| ------------------------------------- | ------------------------------------------------------------------------ |
| `standards suites`                    | What is tested                                                           |
| `standards check`                     | Format, lint, types and the tests your change can affect.                |
| `standards run board`                 | One suite as CI runs it: the build and the stack on its own              |
| `standards run image`                 | Builds the image and asks it what `tests/image.toml` says (needs Docker) |
| `git config core.hooksPath .githooks` | Runs `standards check` before every push from this clone                 |
| `standards wait`                      | After a push: every failure, as soon as it is known                      |

## The app beside its design

The approved design is a working prototype in `tests/board/approved`. `pnpm test:board` opens it and the app in the same browser and compares every screen, and every frame of every movement on a clock of its own. When one differs, the test leaves a strip of pictures in `tests/test-results`: the app's frames over the design's.

Run one movement with `pnpm test:board --grep "a story opens"`. How long things take is in `TIMES` (`packages/press/src/motion.ts`). To see it, play its part of a journey in the demo.

When the look changes on purpose, change the approved copy in the same pull request and say so. That is a design change, so open an issue about it first.
