# Feed

A self-hosted home for passing thoughts. You open it to a blank page and a cursor, write a line, and press **Print it**. The thoughts of a day are that day's newspaper: the newest is its lead, under a picture of the sky it was written under. It runs on your own server and your own Supabase, sits on an iPhone's Home Screen like any app, and needs no signal.

![Writing a thought, a day's paper, a story, every paper so far, and the back page, on a phone](.github/assets/phone.webp)

![The same by night](.github/assets/phone-night.webp)

![On a computer the blank page stays beside the paper](.github/assets/desktop.webp)

To see it move, run it and open `/demo`: the real app on ten invented years, with nothing to set up. **Journeys** on its sign plays all of Feed by itself, like a film: nine walks through the app, from setting it up to a first night, with everything it can show on the way. Go back and on in them as in a music player, and touch the page to have it stand still.

## What it does

- **Write.** Feed opens to a blank page with the cursor on it. Printing a thought takes one press and never waits, and the next blank page is already there.
- **A paper a day.** Your thoughts are laid out as a newspaper, by themselves. Every day of the week has its own paper and ink, and by night the paper goes dark.
- **Every paper so far**, in a rack, by month. Type a few letters and every story with them is there: words, `"phrases"`, `#tags`, `in:march`, `at:home`.
- **Change your mind.** Correct a story and the first version is kept. Choose what leads the day. Throw one away, and have it back for thirty days.
- **The back page.** Your year as a crossword, a white square for each day you wrote, and three clues about you. No scores and no streaks.
- **No signal needed.** Every device holds all of it. What you write without signal is sent when there is some, once.
- **Where, and under what sky**, if you switch them on. The nearest town is worked out on your device; a place can have your own name for it.
- **See how it is connected.** A page in Settings shows every request to your Supabase as it goes, how long it takes and what went wrong, and tests the connection for you.
- **From anywhere.** "Hey Siri, feed thought", the Action button, a link with words in it, or any program, through [an API](docs/api.md) that does everything the app does.
- **In and out.** Everything as one zip of plain files; Markdown, text, CSV and Day One brought in.
- **Private.** One owner, one passcode, and a passkey if you like. No analytics, no language model, and nobody else is asked anything unless you switch it on: [`docs/privacy.md`](docs/privacy.md).

## Run it

```bash
docker compose up --build
```

Then open <http://localhost:3000>. The first visit asks for your Supabase (its address and two keys), makes its tables, and has you choose a passcode, which is then the way in on every device. No environment variables are needed.

Feed is one container with a volume at `/data`. Any host that runs a container with HTTPS in front of it will do; serverless platforms (Vercel and the like) will not, because Feed keeps its configuration on disk and runs jobs in the server. [`docs/deploy.md`](docs/deploy.md) has the rest: hosts, Supabase, updating, and what to back up (the Supabase database, and `/data`).

On an iPhone, open it in Safari and choose Share, then Add to Home Screen.

## More

- [`docs/deploy.md`](docs/deploy.md): deploying, Supabase, updates, backups, monitoring
- [`docs/configuration.md`](docs/configuration.md): every optional setting
- [`docs/privacy.md`](docs/privacy.md): what is sent, and to whom
- [`docs/import-export.md`](docs/import-export.md): the export's files, and what can be brought in
- [`docs/iphone-app.md`](docs/iphone-app.md): what a native app needs, from an address and a token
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
pnpm test:board          # the app beside its approved design, frame by frame
```

Before pushing: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`. [`docs/development.md`](docs/development.md) has every command; [`ARCHITECTURE.md`](ARCHITECTURE.md) explains how it works; [`CLAUDE.md`](CLAUDE.md) holds the rules of the codebase.

## Security

See [`SECURITY.md`](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Claude Code

Place names come from [GeoNames](https://www.geonames.org/) (`cities500`), used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The faces are Gloock, STIX Two Text, Libre Franklin and Grenze Gotisch ([SIL Open Font License](apps/web/public/fonts/LICENSES.md)).
