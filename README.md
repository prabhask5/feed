# Feed

A self-hosted journal of passing thoughts, kept for a lifetime. Write a line or doodle a sketch, stamp it with the moment and the place, and it joins an endless hand-made sketchbook you can scroll back through for decades, search, wander and read as a yearly almanac. Offline-first and installable on iPhone, running on your own server and your own Supabase.

**Status:** early. The journal itself is not built yet. What runs today is the feed on an invented archive: at `/demo`, ten years of thoughts as one endless page with a time ruler and a calendar, by day and by night, installable and working offline. The screens still to be built are drawn at `/design`.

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
