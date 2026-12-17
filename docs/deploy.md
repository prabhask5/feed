# Deploying Feed

Feed is one container. It needs a volume at `/data`, HTTPS in front of port 3000, and a Supabase to keep the journal in. It needs no environment variables: the first visit is a setup wizard.

Serverless platforms (Vercel and the like) are not supported. Feed keeps its configuration on disk and runs background jobs in the server, and neither survives a platform that starts a fresh process for each request.

## The image

Two images are built from the one `Dockerfile`, for amd64 and arm64:

| Image       | Target | What it has                                                                                         |
| ----------- | ------ | --------------------------------------------------------------------------------------------------- |
| `feed`      | `full` | Everything, with the small embedding model that finding thoughts by meaning uses (about 50 MB more) |
| `feed-lite` | `lite` | Everything else. Settings says that meaning is not available; nothing else differs                  |

Both run as the user `node`, listen on 3000, and answer their own health check at `/api/v1/health`.

```bash
docker build --target full -t feed .          # or --target lite
docker run -d --name feed -p 3000:3000 -v feed-data:/data feed
```

or `docker compose up --build`, which does the same with the compose file in the repository.

## Any container host

Whatever builds a `Dockerfile` or runs a compose file will do: give it the volume, put HTTPS in front of it, and point a name at it. On a platform that builds from the repository, choose the Dockerfile build (or `docker-compose.yml`), port 3000, a volume at `/data`, and automatic deploys on `main` if you want updates on every push.

On a plain server, `docker-compose.yml` builds the `full` image, keeps `/data` on a named volume, and publishes port 3000:

```bash
git clone https://github.com/prabhask5/feed.git && cd feed
PORT=127.0.0.1:3000 docker compose up -d --build
```

Then put a reverse proxy with HTTPS in front of port 3000. HTTPS is not optional: the installed app, its offline mode and its passkeys only exist on a secure origin.

If your Supabase is self-hosted on the same machine, Feed must share a Docker network with its database to reach it by name (`supabase-db`): attach the `feed` service to that network, or give the wizard an address the container can reach.

A pull request preview, on a host that offers them, can run with `FEED_DEMO_ONLY=true`, which serves nothing but the demo and needs no Supabase.

## Supabase

Feed keeps the journal in a Supabase of yours, cloud or self-hosted. The wizard at `/setup` asks for:

- the project URL, the anon key and the service role key;
- optionally the Postgres connection string. With it, Feed applies its own schema changes at every start, and can sign a single device out. Without it, it uses the pg-meta endpoint a self-hosted Supabase offers the service role; with neither, the wizard gives you the SQL to paste, and checks that it was run.

Everything Feed makes is prefixed `fd_` and guarded by row level security, so the project can be shared with other apps. Finding thoughts by meaning also needs the `pgvector` extension, which Supabase cloud offers and Feed enables when you switch meaning on.

Then you choose a passcode, which is the way in on every device. Forgot it? Start once with `RESET_PASSCODE=true` and choose another; the journal is not touched.

## Configuration

None is required. Everything optional is in [`configuration.md`](configuration.md): `APP_SECRET` (to keep the key that protects the saved configuration out of `/data`), the Supabase values (to set them without the wizard), and the addresses of the outside services Feed can be told to use.

## Updating

Pull or rebuild the image and start it again. Schema changes are applied at start, beside the server coming up, and each can be run any number of times. In the browser, a new version waits until every window of the old one has closed, and is there the next time the app is opened: nothing changes under a thought being written.

## Backups

Two things hold everything:

- **The Supabase database.** Every thought, sketch, place and setting is in Postgres. Back the database up as you back up any Postgres.
- **`/data`.** The saved configuration (encrypted) and the secrets Feed generated: the key that encrypts the configuration unless `APP_SECRET` is set, the passcode's hash, the keys notifications are signed with.

A phone or a browser holds a full copy of the journal for working with no network, but it is a mirror, not a backup: signing out removes it. The one thing that exists only on a device is a thought written there and not yet sent, and the app says how many there are.

Settings can also export everything as one zip of plain files; see [`import-export.md`](import-export.md).

## Watching it

`GET /api/v1/health` answers `{ "status": "ok" | "degraded", "mode": "journal" | "demo", "checks": … }`, and says which check failed when one does. An HTTP monitor that looks for `"status":"ok"` is enough.
