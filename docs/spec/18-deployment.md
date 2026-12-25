# 18 — Deployment

## The image

- One image, from a multi-stage `Dockerfile` on `node:26-bookworm-slim`, for amd64 and arm64. It holds Next's standalone output and `public/` (fonts, icons, the list of places); runs as `node`, listens on 3000, keeps what it must in `VOLUME /data`, and answers its own health check at `/api/v1/health`.
- The JavaScript is the same for every architecture, so it is built once on the building machine's own, and only the runtime stage is made for each.
- No image is published (spec 21): whoever hosts Feed builds it, with `docker compose up --build` or on a platform that builds a `Dockerfile` from the repository. It needs a volume at `/data` and HTTPS in front of port 3000. Nothing in the repository names a particular host.
- Serverless platforms (Vercel and the like) are not supported: Feed keeps its configuration on disk and runs jobs in the server.

## Setting up

Feed needs no environment variables. Every address of a new one leads to `/setup`, three sheets of paper:

1. **Where your papers live**: the Supabase address, its two keys, and, if the tables cannot be made with the keys alone, a Postgres connection string. Each is checked by itself and ticked off, and one that is wrong says so beside it. Then the tables are made. Values the server's environment sets are shown as set. Without a way in to the database the script to paste is offered instead, and what it made is checked.
2. **A passcode**: six digits or more, chosen on the squares it is then asked for with (spec 05).
3. **Two small things**: whether thoughts say where they were written, and what weather it was. Both are off, and can change later.

It ends on the blank page, with the cursor on it. Setup is closed to everyone but the owner after that. Everything it asks can also be set by the server's environment (`docs/configuration.md`) or through the API (spec 22).

## The demo

- `/demo` is the real app on ten invented years, made in the browser from a seed (spec 19) and held in memory: nothing is stored or sent, no Supabase client is made, and the device is not asked where it is. What needs a server (the lock, devices, tokens) is not in its settings.
- `FEED_DEMO_ONLY=true` turns a whole instance into the demo, for previews of pull requests on a public repository: every page leads to `/demo`, the health check reports `"mode": "demo"`, and every other API route answers 404 with the code `demo_only`.
- `/design/press` is the pressroom: every movement by itself, with slow motion, and every paper, size, picture and empty page. It holds invented words only, and is on every instance.

## Supabase

Supabase cloud or self-hosted. Every object is prefixed `fd_` and guarded by row level security, so the project can be shared with other apps, such as the owner's Stellar.

## Watching and backing up

- `/api/v1/health` answers `{ "status", "mode", "checks" }`: `ok`, or `degraded` when Supabase cannot be reached, migrations are waiting, or the jobs have stopped. A monitor that looks for `"status":"ok"` is enough.
- Everything that matters is in Postgres and in `/data` (configuration and secrets). A device's store is a mirror and not a backup, except for what it has not sent yet.

## Acceptance criteria

- [x] The image builds for both architectures, does not run as root, passes its health check, and keeps `/data` over a restart. (`tests/image.toml`)
- [x] A new server is taken from nothing to a page to write on; a wrong value says which it is; the configuration is encrypted; setup closes. (`tests/e2e/setup.spec.ts`)
- [x] `FEED_DEMO_ONLY=true`: no setup, no Supabase, the demo. (`tests/e2e/demo-only.spec.ts`; `tests/image.toml`)
- [x] The health check's states. (`tests/unit/health.test.ts`; `tests/e2e/health.spec.ts`)
