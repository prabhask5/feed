# Feed

A self-hosted journal of passing thoughts, kept for a lifetime. Write a line or doodle a sketch, stamp it with the moment and the place, and it joins an endless hand-made sketchbook you can scroll back through for decades, search, wander and read as a yearly almanac. Offline-first and installable on iPhone, running on your own server and your own Supabase.

**Status:** in progress. The journal works: set it up at `/setup`, sign in with your passcode, and write, sketch, edit, pin and throw away thoughts that are kept on the device first and synced to your Supabase, offline or not, with the place they were written if you switch that on. Search it, wander it by its doorways, read each year back as an almanac, answer an earlier thought, and draw a prompt card when the page is blank. Settings has an export of everything as one zip of plain files, and brings in a Feed export, Markdown or text, CSV, Day One or notes. A year prints as an A5 book with an index, and `/api/v1` does all of it for other programs. A daily nudge can be switched on, and [a Shortcut](docs/shortcut.md) sends a thought from Siri. Switch on meaning and your own server reads the thoughts with a small model, for echoes, search by idea and a constellation of everything you have thought; `/demo` shows the feed on ten invented years.

![The feed on a phone, by day and by night](.github/assets/design/feed-phone.jpg) The design is in [`docs/spec/`](docs/spec/README.md) and the build order in [`docs/milestones.md`](docs/milestones.md).

## Run it

With Docker:

```bash
docker compose up --build
```

Then open <http://localhost:3000>, or <http://localhost:3000/demo> for the demo. The first visit is the setup wizard: it asks for your Supabase (its URL and two keys), prepares the database, and has you choose a passcode, which is then the way in on every device. Thoughts are kept on the device first and sent when there is a network, so Feed works with none. On each device Feed locks itself after five minutes away and opens again with the passcode, or Face ID or Touch ID, with or without a network. Forgot it? Start once with `RESET_PASSCODE=true` and choose another; your thoughts are not touched.

Feed runs as one container with a volume at `/data`. It needs no environment variables; the optional ones are listed in [`docs/configuration.md`](docs/configuration.md). Set `FEED_DEMO_ONLY=true` to serve nothing but the demo.

Serverless platforms (Vercel and the like) are not supported: Feed keeps its configuration on disk and runs background jobs in the server.

## Development

Needs Node 24, pnpm (through Corepack) and Docker.

```bash
corepack enable
pnpm install
pnpm dev                 # the app on http://localhost:3000
pnpm dev:seed            # print what an invented archive holds
pnpm build && pnpm budgets
pnpm test                # unit tests
pnpm test:e2e            # Playwright, against the production build
pnpm test:image          # build the container image and run it
pnpm bake                # regenerate the baked paper, ink textures, icons and launch images
pnpm perf                # the speed budgets, measured on 200,000 thoughts
pnpm screenshots         # every design screen, phone and desktop
```

Before pushing: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. [`docs/development.md`](docs/development.md) has every command; [`ARCHITECTURE.md`](ARCHITECTURE.md) explains how what exists works; [`CLAUDE.md`](CLAUDE.md) holds the rules of the codebase.

## Security

See [`SECURITY.md`](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Claude Code

Place names come from [GeoNames](https://www.geonames.org/) (`cities500`), used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The list is reduced and repacked for the device by `scripts/places.ts`.
