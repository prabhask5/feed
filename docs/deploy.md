# Deploying Feed

Feed is one container. It needs a volume at `/data`, HTTPS in front of port 3000, and a Supabase to keep the journal in. It needs no environment variables: the first visit sets it up.

Serverless platforms (Vercel and the like) are not supported. Feed keeps its configuration on disk and runs background jobs in the server, and neither survives a platform that starts a fresh process for each request.

## The image

One image is built from the `Dockerfile`, for amd64 and arm64. It runs as the user `node`, listens on 3000, and answers its own health check at `/api/v1/health`.

```bash
docker build -t feed .
docker run -d --name feed -p 3000:3000 -v feed-data:/data feed
```

or `docker compose up --build`, which does the same with the compose file in the repository.

## Any container host

Whatever builds a `Dockerfile` or runs a compose file will do: give it the volume, put HTTPS in front of it, and point a name at it. On a platform that builds from the repository, choose the Dockerfile build (or `docker-compose.yml`), port 3000, a volume at `/data`, and automatic deploys on `main` if you want updates on every push.

On a plain server, `docker-compose.yml` builds the image, keeps `/data` on a named volume, and publishes port 3000:

```bash
git clone https://github.com/prabhask5/feed.git && cd feed
PORT=127.0.0.1:3000 docker compose up -d --build
```

Then put a reverse proxy with HTTPS in front of port 3000. HTTPS is not optional: the installed app, and its offline mode only exist on a secure origin.

If your Supabase is self-hosted on the same machine, Feed must share a Docker network with its database to reach it by name (`supabase-db`): attach the `feed` service to that network, or give setup an address the container can reach.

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

Settings → **Write from anywhere** makes the token. Stop it there afterwards.

A pull request preview, on a host that offers them, can run with `FEED_DEMO_ONLY=true`, which serves nothing but the demo and needs no Supabase.

## Supabase

Feed keeps the journal in a Supabase of yours, cloud or self-hosted. The first visit asks for:

- its address, the anon key and the service role key;
- the Postgres connection string, if you have it (under "The tables can’t be made with the keys alone?"). With it, Feed applies its own schema changes at every start, and can sign a single device out. Without it, it uses the pg-meta endpoint a self-hosted Supabase offers the service role; with neither, setup gives you the SQL to paste, and checks that it was run.

Everything Feed makes is prefixed `fd_` and guarded by row level security, so the project can be shared with other apps.

Then you choose a passcode, which is the way in on every device. Forgot it? Start once with `RESET_PASSCODE=true` and choose another; the journal is not touched.

## Configuration

None is required. Everything optional is in [`configuration.md`](configuration.md): `APP_SECRET` (to keep the key that protects the saved configuration out of `/data`), the Supabase values (to set them without being asked), and the addresses of the outside services Feed can be told to use.

## Updating

Pull or rebuild the image and start it again. Schema changes are applied at start, beside the server coming up, and each can be run any number of times. In the browser a new version waits: a slip says that a new edition is ready, and it comes in when you press "Open it", or the next time the app is opened. Nothing changes under a thought being written.

**From a version with the sketchbook** (before The Edition): migration 0012 runs at the first start and drops the tables of what is gone (meaning, nudges). Every thought stays, with its drawing. There is no `lite` image any more, and the `Dockerfile`'s last stage is still named `full`: a platform told to build the target `lite` must be told to build the default one.

## Backups

Two things hold everything:

- **The Supabase database.** Every thought, drawing, place and setting is in Postgres. Back the database up as you back up any Postgres.
- **`/data`.** The saved configuration (encrypted) and the secrets Feed generated: the key that encrypts the configuration unless `APP_SECRET` is set, the passcode's hash.

A phone or a browser holds a full copy of the journal for working with no network, but it is a mirror, not a backup: signing out removes it. The one thing that exists only on a device is a thought written there and not yet sent, and the app says how many there are.

Settings can also export everything as one zip of plain files; see [`import-export.md`](import-export.md).

## Watching it

`GET /api/v1/health` answers `{ "status": "ok" | "degraded", "mode": "journal" | "demo", "checks": … }`, and says which check failed when one does. An HTTP monitor that looks for `"status":"ok"` is enough.
