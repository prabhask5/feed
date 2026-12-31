# Deploying Feed

Feed is one container. It needs a volume at `/data`, HTTPS in front of port 3000, and a Supabase to keep the journal in. It needs no environment variables: the first visit sets it up.

Serverless platforms (Vercel and the like) are not supported. Feed keeps its configuration on disk and runs background jobs in the server, and neither survives a platform that starts a fresh process for each request.

## On a server of your own

```bash
git clone https://github.com/prabhask5/feed.git && cd feed
echo "PORT=127.0.0.1:3000" > .env
docker compose up -d --build
```

This builds the image, keeps `/data` on a named volume, starts Feed again after a reboot, and listens on port 3000 of the machine itself, not of the network it is on. (`.env` can hold everything in [`.env.example`](../.env.example); nothing in it is required.) Building takes a few minutes the first time. There is no published image: Feed is always built from the repository, for amd64 or arm64. It runs as the user `node`, takes about 100 MB of memory at rest, and answers its own health check at `/api/v1/health`.

Then put a reverse proxy with HTTPS in front of it. HTTPS is not optional: a browser installs an app, and lets it work offline, only on a secure address. With [Caddy](https://caddyserver.com), which gets the certificate itself, this is all of it:

```
feed.example.com {
	reverse_proxy 127.0.0.1:3000
}
```

Without Compose:

```bash
docker build -t feed .
docker run -d --name feed --restart unless-stopped -p 127.0.0.1:3000:3000 -v feed-data:/data feed
```

## On a container platform

Whatever builds a `Dockerfile` or runs a compose file will do. Choose the Dockerfile build (or `docker-compose.yml`), port 3000 and a volume at `/data`, give it a name with HTTPS, and switch on automatic deploys from `main` if you want every update by itself.

### A gate in front of it

Feed asks for a passcode by itself. If you put another gate in front (Cloudflare Access, an authenticating proxy), leave out two paths and close everything else:

| Path    | What is there                                                                                                                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/demo` | Demo mode, which holds nothing of yours, and the files every page is made of. An app on a Home Screen gets its new editions from here when the gate has shut. |
| `/api`  | The API. Every route asks for a session or a token of its own, but for the health check, setting up and the description of the API.                           |

### Looking at it from outside

`scripts/live-check.mjs` looks at a Feed that is running: that it is well, that the demo opens with nothing but what is under `/demo`, that everything else is shut, and, with an API token, that writing, papers, search, sync and throwing away work. It is safe on a real journal: it works only on a few thoughts of its own on an empty day of 1901, prints no thought, asks for no list of them, and deletes for good what it wrote.

```bash
FEED_URL=https://feed.example.com FEED_TOKEN=fd_… node scripts/live-check.mjs
```

Settings → **API tokens** makes the token. Stop it there afterwards.

A pull request preview, on a host that offers them, can run with `FEED_DEMO_ONLY=true`, which serves nothing but the demo and needs no Supabase.

## Supabase

Feed keeps the journal in a Supabase of yours. Everything it makes there is prefixed `fd_` and guarded by row level security, so the project can be shared with other apps.

The first visit asks for these:

| Setup asks for             | On supabase.com                                                                                | Self-hosted                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Supabase address           | The project's URL, `https://<project>.supabase.co`, under _Connect_                            | The address of your API gateway                          |
| Publishable key (anon)     | _Settings → API Keys_: the publishable key, `sb_publishable_…`                                 | `ANON_KEY`                                               |
| Secret key (service role)  | _Settings → API Keys_: the secret key, `sb_secret_…`                                           | `SERVICE_ROLE_KEY`                                       |
| Postgres connection string | Optional. _Connect_ → the **session pooler** string, or the direct one if your server has IPv6 | Optional. `postgresql://postgres:…@<host>:5432/postgres` |

Supabase used to call its two keys `anon` and `service_role`. Keys of that kind work too. The secret key stays on your server, encrypted in `/data`; no browser is ever given it.

**The connection string is worth giving.** With it Feed makes its own tables, applies its own changes to them at every update, and can sign out a single device. Without it, Feed tries the pg-meta endpoint of a self-hosted Supabase; where there is none (as on supabase.com), setup gives you the SQL to paste into the SQL editor and checks that it was run. After an update that changes the tables, Settings → Connection does the same. To add the string later, set `DATABASE_URL` in `.env`.

**Set Feed up as soon as it can be reached.** Until that is done, whoever opens the address can do it. After that, setup is closed to everybody but you.

Then you choose a passcode, which is the way in on every device. Setup ends with two things to do yourself: switch off sign-ups in Supabase, since nobody else has any business there, and back up `/data`.

Forgot the passcode? Start Feed once with `RESET_PASSCODE=true` and choose another; the journal is not touched.

### A Supabase on the same machine

Feed has to reach it from inside its container, where `localhost` is Feed itself. Put Feed on Supabase's Docker network, and its services can be reached by their names (`supabase-db` for Postgres). A `docker-compose.override.yml` beside the compose file does it; `docker network ls` shows what the network is called:

```yaml
services:
  feed:
    networks: [default, supabase]
networks:
  supabase:
    external: true
    name: supabase_default
```

The Supabase address itself must be one that your phone reaches too, since devices keep in step with it directly.

## Configuration

None is required. Everything optional is in [`configuration.md`](configuration.md): `APP_SECRET` (to keep the key that protects the saved configuration out of `/data`), the Supabase values (to set them without being asked), and the addresses of the outside services Feed can be told to use.

## Updating

```bash
git pull && docker compose up -d --build
```

[`CHANGELOG.md`](../CHANGELOG.md) says what is new. Changes to the tables are applied at start, beside the server coming up, and each can be run any number of times. In the browser a new version waits: Feed says that a new edition is ready, and it comes in when you press "Open it", or the next time the app is opened. Nothing changes under a thought being written.

## Backups

Two things hold everything:

- **The Supabase database.** Every thought, drawing, place and setting is in Postgres. Back the database up as you back up any Postgres.
- **`/data`.** The saved configuration (encrypted) and the secrets Feed generated: the key that encrypts the configuration unless `APP_SECRET` is set, the passcode's hash.

To move to another server, bring both back and start Feed there.

A phone or a browser holds a full copy of the journal for working with no network, but it is a mirror, not a backup: signing out removes it. The one thing that exists only on a device is a thought written there and not yet sent, and the app says how many there are.

Settings can also export everything as one zip of plain files; see [`import-export.md`](import-export.md).

## Watching it

`GET /api/v1/health` answers `{ "status": "ok" | "degraded", "mode": "journal" | "demo", "checks": … }`, and says which check failed when one does. An HTTP monitor that looks for `"status":"ok"` is enough.
