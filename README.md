# Feed

**A private, self-hosted journal for passing thoughts, laid out as a daily newspaper.**

You open Feed to a blank page and a cursor, write a line, and press **Print it**. The thoughts of a day are that day's paper: the newest is its lead, under a picture of the sky it was written under. It is one container on your own server, keeps everything in your own [Supabase](https://supabase.com), installs on an iPhone like any app, and works fully offline.

**[Try the live demo](https://feed.prabhas.io/demo)**: the real app on ten invented years, in your browser, with nothing to sign up for. _Journeys_ on its sign plays all of Feed by itself, like a film.

![Writing a thought, a day's paper, a story, every paper so far, and the back page, on a phone](.github/assets/phone.webp)

![The same by night](.github/assets/phone-night.webp)

![On a computer the blank page stays beside the paper](.github/assets/desktop.webp)

## What it does

- **Write.** Feed opens to a blank page with the cursor on it. Printing a thought takes one press and never waits, and the next blank page is already there.
- **A paper a day.** Your thoughts are laid out as a newspaper, by themselves. Every day of the week has its own paper and ink, and by night the paper goes dark.
- **Every paper so far**, in a rack, by month. Type a few letters and every story with them is there: words, `"phrases"`, `#tags`, `in:march`, `at:home`.
- **Change your mind.** Correct a story and the first version is kept. Choose what leads the day. Throw one away, and have it back for thirty days.
- **The back page.** Your year as a crossword, a white square for each day you wrote, and three clues about you. No scores and no streaks.
- **No signal needed.** Every device holds all of it. What you write without signal is sent when there is some, once.
- **Where, and under what sky**, if you switch them on. The nearest town is worked out on your device; a place can have your own name for it.
- **See how it is connected.** A page in Settings shows every request to your Supabase as it goes, how long it takes and what went wrong, and tests the connection for you.
- **From anywhere.** "Hey Siri, feed thought", the iPhone's Action button, a link with words in it, or any program, through [an API](docs/api.md) that does everything the app does.
- **In and out.** Everything as one zip of plain files; Markdown, text, CSV and Day One brought in.
- **Private.** One owner, one passcode, and a passkey if you like. No analytics, no language model, and nobody else is asked anything unless you switch it on: [`docs/privacy.md`](docs/privacy.md).

### What it is not

Feed is for one person: there are no accounts, no sharing and no comments. A thought is words, so there are no photos or attachments. And there are no AI features, by choice.

## Run it

You need:

- **Docker** with Compose, on amd64 or arm64. At rest Feed takes about 100 MB of memory.
- **A Supabase project** of yours, on [supabase.com](https://supabase.com) or self-hosted. Feed can share one with other apps.
- **HTTPS** in front of it, to install it on a phone and to use it offline. On your own computer `http://localhost` will do.

```bash
git clone https://github.com/prabhask5/feed.git && cd feed
docker compose up -d --build
```

Then open <http://localhost:3000>. The first visit asks for your Supabase (its address and two keys), makes its tables, and has you choose a passcode, which is then the way in on every device. There is no configuration file to write, and no environment variable is required.

Only want to look at it? `FEED_DEMO_ONLY=true docker compose up --build` serves the demo and needs no Supabase.

**To use it for real**, read [`docs/deploy.md`](docs/deploy.md): where to find the Supabase keys, HTTPS, updating, and the two things to back up (the Supabase database, and the `/data` volume). Serverless platforms such as Vercel will not do, because Feed keeps its configuration on disk and runs jobs in the server.

**On an iPhone**, open your address in Safari and choose Share, then Add to Home Screen. There is also an app of its own in [`ios/`](ios), with widgets, controls, a share sheet and Siri: it needs your address and a token from Settings, API tokens. It is not in the App Store; [standards](https://github.com/prabhask5/standards/blob/main/docs/iphone.md) builds and signs it for your own iPhone.

## Documentation

| For                                                                | Read                                                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Deploying, Supabase, updates, backups, monitoring                  | [`docs/deploy.md`](docs/deploy.md)                                        |
| Every optional setting                                             | [`docs/configuration.md`](docs/configuration.md)                          |
| What is sent, and to whom                                          | [`docs/privacy.md`](docs/privacy.md)                                      |
| The export's files, and bringing in Markdown, text, CSV or Day One | [`docs/import-export.md`](docs/import-export.md)                          |
| The REST API, and an iOS Shortcut that uses it                     | [`docs/api.md`](docs/api.md), [`docs/shortcut.md`](docs/shortcut.md)      |
| Writing an app of your own for it                                  | [`docs/iphone-app.md`](docs/iphone-app.md)                                |
| How it works, and how it is meant to behave                        | [`ARCHITECTURE.md`](ARCHITECTURE.md), [`docs/spec/`](docs/spec/README.md) |
| What has changed                                                   | [`CHANGELOG.md`](CHANGELOG.md)                                            |

## Development

With Node 24 or newer, [pnpm](https://pnpm.io/installation) 12 and Docker:

```bash
pnpm install
pnpm stack:up            # a small local Supabase
pnpm dev                 # the app on http://localhost:3000, the demo at /demo
pnpm dev:seed --into http://localhost:3000    # sets it up and fills it with invented thoughts
```

[`docs/development.md`](docs/development.md) goes on from there, [`ARCHITECTURE.md`](ARCHITECTURE.md) explains how it works, and [`CONTRIBUTING.md`](CONTRIBUTING.md) says how a change goes. It is TypeScript throughout: Next.js and React, IndexedDB on the device, Postgres functions on the server.

## Security

Please report a vulnerability privately: [`SECURITY.md`](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Claude Code

Place names come from [GeoNames](https://www.geonames.org/) (`cities500`), used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The faces are Gloock, STIX Two Text, Libre Franklin and Grenze Gotisch ([SIL Open Font License](apps/web/public/fonts/LICENSES.md)).
