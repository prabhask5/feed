# Feed

A self-hosted journal of passing thoughts, kept for a lifetime. Write a line or doodle a sketch, stamp it with the moment and the place, and it joins an endless hand-made sketchbook you can scroll back through for decades, search, wander and read as a yearly almanac. It runs on your own server and your own Supabase, installs on an iPhone, and works with no network at all.

![The feed on a phone, by day and by night](.github/assets/design/feed-phone.jpg)

![The feed on a desktop](.github/assets/design/feed-desktop.jpg)

More screens, phone and desktop: [`screens-phone.jpg`](.github/assets/design/screens-phone.jpg), [`screens-desktop.jpg`](.github/assets/design/screens-desktop.jpg). To see it move, run it and open `/demo`: the real interface on ten invented years, with nothing to set up.

## What it does

- **Write, or draw.** The app opens to a blank scrap of paper and a cursor. A thought is a few words, a sketch (pencil, pen and marker, with pressure), or both.
- **Stamped.** Each thought keeps the moment and the time zone it was written in, and, if you switch it on, the place, worked out on the device itself.
- **One endless sketchbook.** Decades scroll as smoothly as a week, with a ruler down the edge to move through time and a calendar to jump to any day.
- **Yours offline.** Every device holds the whole journal. Writing, search and the almanac never wait on the network; what you write with none is sent when there is one, exactly once.
- **Search and wander.** Full-text search with filters, and doorways: on this day, a riffle through the pages, a map of where you wrote, the clock, an index, a word's history, the sketchbook, threads.
- **The almanac.** Your life in figures, and a book for each year, which prints as an A5 book with an index.
- **Sparks.** Answer an earlier thought; draw a prompt card when the page is blank; one quiet notification a day, if you ask for it.
- **By meaning** (optional): your own server reads the thoughts with a small model, for thoughts that echo one another, search by idea, and a constellation of everything you have thought. Nothing leaves the server, and there is no language model anywhere in Feed.
- **In and out.** Export everything as one zip of plain files; bring in Markdown, text, CSV or Day One. A small API and an iOS Shortcut ("Hey Siri, feed thought").
- **Private.** One owner, one passcode, Face ID or Touch ID on the device. No analytics, no third parties unless you switch one on: see [`docs/privacy.md`](docs/privacy.md).

## Run it

```bash
docker compose up --build
```

Then open <http://localhost:3000>. The first visit is a setup wizard: it asks for your Supabase (its URL and two keys), prepares the database, and has you choose a passcode, which is then the way in on every device. No environment variables are needed.

Feed is one container with a volume at `/data`. Any host that runs a container with HTTPS in front of it will do; serverless platforms (Vercel and the like) will not, because Feed keeps its configuration on disk and runs background jobs in the server. [`docs/deploy.md`](docs/deploy.md) has the images, deploying on any container host, connecting Supabase, updating, and what to back up (the Supabase database, and `/data`).

On an iPhone, open it in Safari and choose Share, then Add to Home Screen.

## More

- [`docs/deploy.md`](docs/deploy.md): deploying, Supabase, updates, backups, monitoring
- [`docs/configuration.md`](docs/configuration.md): every optional setting
- [`docs/privacy.md`](docs/privacy.md): what is sent, and to whom
- [`docs/import-export.md`](docs/import-export.md): the export's files, and what can be brought in
- [`docs/api.md`](docs/api.md) and [`docs/shortcut.md`](docs/shortcut.md): the API, and the iOS Shortcut
- [`docs/spec/`](docs/spec/README.md): how it is meant to behave, in full

## Development

Needs Node 24, pnpm (through Corepack) and Docker.

```bash
corepack enable
pnpm install
pnpm stack:up            # a local Supabase-compatible stack
pnpm dev                 # the app on http://localhost:3000
pnpm build && pnpm budgets
pnpm test                # unit tests
pnpm test:e2e            # Playwright, against the production build
```

Before pushing: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. [`docs/development.md`](docs/development.md) has every command; [`ARCHITECTURE.md`](ARCHITECTURE.md) explains how it works; [`CLAUDE.md`](CLAUDE.md) holds the rules of the codebase.

## Security

See [`SECURITY.md`](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Claude Code

Place names come from [GeoNames](https://www.geonames.org/) (`cities500`), used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The embedding model is [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) (Apache-2.0), fetched when the full image is built. The faces are Fraunces, Shadows Into Light and Barlow Condensed (SIL Open Font License).
