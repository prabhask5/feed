# 18 — Deployment

## Image

- `Dockerfile`, multi-stage on `node:24-bookworm-slim`: the runtime holds Next's standalone output, `public/` (baked art, geocoder data, fonts) and, in a separate layer, the embedding model (spec 14) with its checksum; runs as `node`, exposes 3000, `VOLUME /data`, health check on `/api/v1/health`.
- The JavaScript is the same for every architecture, so the build stages run once on the building machine's own architecture and only the runtime stage is made per target. The two variants are the Dockerfile targets `full` (the default) and `lite`.
- Two tags per release: `feed` (full) and `feed-lite` (no embedding model and no runtime for it: about 50 MB smaller; 301 MB against 351 MB for arm64 as built on 2026-12-02), published to GHCR for amd64 and arm64.
- Any host that builds the `Dockerfile` or runs `docker-compose.yml`, with a volume at `/data` and HTTPS in front of port 3000, works. Nothing in the repository names a particular host. Serverless platforms (Vercel and the like) are not supported: the app needs the on-disk config and the job loop. This is said in the README with the reason.

## Hosting (the owner's homelab)

- One app from the GitHub repository on the owner's self-hosted container platform: Dockerfile build, automatic deploys on `main`, domain `feed.<domain>` → 3000 with HTTPS through the platform's reverse proxy, volume mounted at `/data`, the image's health check with rollback on a failed update.
- **Previews** on pull requests labelled `preview`, at `*.preview.<domain>`, running with `FEED_DEMO_ONLY=true`: no Supabase, no setup, the demo archive only. This makes previews safe on a public repository and is how the owner reviews design on the phone (spec 03). Any host with pull request previews works the same way.
- Owner actions (listed in the pull request that first needs them): the platform's access to the repository, DNS `feed` and the preview wildcard, the volume, the `preview` label.

## Demo mode

- `/demo` runs the real interface on an invented archive generated in the browser from a seed (spec 19), held in memory: the outbox neither stores nor sends, no Supabase client is created, no geolocation. A cookie (`fd-demo`) lets the shells open without a session.
- The demo archive is written to look good: ten years of believable, varied, invented thoughts (not lorem ipsum), sketches drawn by the toolkit's sketch generator, places across a few invented-but-plausible life moves, replies, prompts. It is what screenshots and visual baselines are made from.
- `FEED_DEMO_ONLY=true` turns the whole instance into the demo (previews): every page redirects to `/demo`, the health endpoint reports `"mode": "demo"`, and every other API route answers 404 with the code `demo_only`.

## Supabase

- Works with Supabase cloud or self-hosted. The wizard asks for the URL, anon key, service role key and optionally a Postgres connection string (for migrations and pgvector; reachable from the container). `pgvector` is enabled by a migration if meaning is turned on.
- Can share a Supabase project with other apps (every object is `fd_`-prefixed and RLS-guarded), e.g. the owner's Stellar instance.

## Monitoring and backups

- `/api/v1/health` answers `{ "status", "mode", "checks" }` and reports `ok` / `degraded` (Supabase unreachable, migrations pending, job loop stalled) for an Uptime Kuma HTTP keyword monitor.
- Backups: everything that matters is in Postgres (the owner's server backs up Supabase databases) and `/data` (config and secret). The README's backup section names both. Each device's local store is a mirror, not a backup, except for unsent outbox entries.

## Acceptance criteria

- [x] Image builds for both architectures, runs as non-root, passes its health check, and survives a restart with `/data` (CI `images` job). (CI's `images` stage, four jobs; `tests/image/smoke.sh`)
- [x] `feed-lite` has no model and meaning reports unavailable (e2e against the lite image). (`tests/image/smoke.sh`: the lite image holds no model, no runtime library and names no model folder; `tests/e2e/meaning.spec.ts` "a server with no model says that meaning is not available…" runs wherever the model has not been fetched)
- [x] `FEED_DEMO_ONLY=true`: no setup, no Supabase calls, the demo archive (e2e network assertion). (`tests/e2e/demo-only.spec.ts`)
- [x] Health endpoint states (unit + e2e). (`tests/unit/health.test.ts`; `tests/e2e/health.spec.ts`)
- [x] Deployed to the owner's server, December 2026: built from the Dockerfile there, with `/data` on a volume. What that deployment met is in CLAUDE.md §5. Preview deployments were not tried.
