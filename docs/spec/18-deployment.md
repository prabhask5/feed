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

- **Demo mode is the whole app on invented things, under `/demo`.** It is switched on in Settings, or by opening `/demo`, and lasts in that tab until it is left or the tab is closed: every other address of the app leads to the same one under `/demo`. Feed opened anew is always the journal, so that a thought is never printed into the demo by mistake.
- A **slip at the head of the page** says that this is the demo and leads out of it. Left, the owner is in their journal, and is asked for the passcode first if the lock is on: whoever it was shown to has the device in their hand.
- **"Journeys"** on that slip play all of Feed by themselves: nine walks through the app, one after another or any one alone. Each begins where somebody would, gets everywhere by pressing what is on the page, and never jumps; what goes wrong in life goes wrong on the way. Everything Feed can show is in one of them by day (setting up and each way it goes wrong, the empty pages, writing, a day's paper, a story, the other papers, a search, the back page, no signal, a full device, a server that refuses, being signed out, a new phone, two devices, every setting and the page behind it, the lock, bringing in and taking out, the connection), and all of the look again by night. A screen, a movement or a message is given its moment in the same pull request.
- A journey is slow enough to follow: a line at the head of the page says what is about to happen, there is time to read it, then it happens, then it is left to be looked at. A dot shows where a finger presses, and a keyboard comes up as a phone's would. It never waits for the owner. **A touch anywhere has all of it stand still**, in the middle of a movement as well, and another goes on. The slip can begin the journey again, go to the next, or stop; stopped, one is where it was, with everything to press, and "Go on with" takes it up there.
- Everything in it is the real thing: the same pages and the same sync, with an invented server, network and map around them in the browser. Nothing is sent, and **nothing of the owner's is read or changed**, on their device or on their server: the page cannot ask the API for anything, and what the device keeps for the demo is kept in the tab.
- **`/demo` and `/api` are all that has to be open.** Every file a page is made of is under `/demo` too, and so is what the service worker fetches. So a gate in front of the app (Cloudflare Access and the like) can leave out those two paths and close everything else: the demo works for anybody, a program with a token or a phone with a session reaches the API, and an app on a Home Screen goes on getting new editions when the gate's own session has run out.
- On a Home Screen the demo is an app of its own, _Feed demo_, beside the journal's.
- `FEED_DEMO_ONLY=true` turns a whole instance into the demo, for previews of pull requests on a public repository: every address leads to the same one under `/demo`, there is no way out, the health check reports `"mode": "demo"`, and every other API route answers 404 with the code `demo_only`.
- `/demo/design/press` is the pressroom: every movement by itself, with slow motion, and every paper, size, picture and empty page. It holds invented words only, and is on every instance.

## Supabase

Supabase cloud or self-hosted. Every object is prefixed `fd_` and guarded by row level security, so the project can be shared with other apps, such as the owner's Stellar.

## Watching and backing up

- `/api/v1/health` answers `{ "status", "mode", "checks" }`: `ok`, or `degraded` when Supabase cannot be reached, migrations are waiting, or the jobs have stopped. A monitor that looks for `"status":"ok"` is enough.
- Everything that matters is in Postgres and in `/data` (configuration and secrets). A device's store is a mirror and not a backup, except for what it has not sent yet.

## Acceptance criteria

- [x] The image builds for both architectures, does not run as root, passes its health check, and keeps `/data` over a restart. (`tests/image.toml`)
- [x] A new server is taken from nothing to a page to write on; a wrong value says which it is; the configuration is encrypted; setup closes. (`tests/e2e/setup.spec.ts`)
- [x] `FEED_DEMO_ONLY=true`: no setup, no Supabase, the demo. (`tests/e2e/demo-only.spec.ts`; `tests/image.toml`)
- [x] In demo mode nothing is asked for outside `/demo`, and nothing of the owner's is shown, taken out or changed; a lock that is on asks when it is left; every journey plays to its end without missing a step, and stands still at a touch. (`tests/e2e/demo.spec.ts`)
- [x] With everything but `/demo` and `/api` shut, the app opens, syncs and keeps itself for offline. (`tests/e2e/demo.spec.ts`)
- [x] The health check's states. (`tests/unit/health.test.ts`; `tests/e2e/health.spec.ts`)
