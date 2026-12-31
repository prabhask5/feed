# 18 — Deployment

## The image

- One image, from a multi-stage `Dockerfile` on `node:26-bookworm-slim`, for amd64 and arm64. It holds Next's standalone output and `public/` (fonts, icons, the list of places); runs as `node`, listens on 3000, keeps what it must in `VOLUME /data`, and answers its own health check at `/api/v1/health`.
- The JavaScript is the same for every architecture, so it is built once on the building machine's own, and only the runtime stage is made for each.
- No image is published and no release is tagged: whoever hosts Feed builds it from `main`, with `docker compose up --build` or on a platform that builds a `Dockerfile` from the repository. It needs a volume at `/data` and HTTPS in front of port 3000. Nothing in the repository names a particular host.
- Serverless platforms (Vercel and the like) are not supported: Feed keeps its configuration on disk and runs jobs in the server.

## Setting up

Feed needs no environment variables. Every address of a new one leads to `/setup`, three sheets of paper:

1. **Where your papers live**: the Supabase address, its two keys, and, if the tables cannot be made with the keys alone, a Postgres connection string. Each field is looked at as it is left: it gets a tick, or says in words what is wrong with it. A Supabase that is there and unwell (it is starting, or busy) is said to be that, and no key is blamed for it. _Connect_ then ticks off what it has done: reached it, both keys work, live updates are on, tables are ready. Values the server's environment sets are shown as set. Without a way in to the database the script to paste is offered instead, and what it made is checked.
2. **A passcode**: six to twelve digits, chosen on the squares it is then asked for with, and a passkey beside it for whoever wants one (spec 05).
3. **Two small things**: whether thoughts say where they were written, and what weather it was. Both are off, and can change later. Beside them it says the two things to do on the server: switch off sign-ups in Supabase, and back up `/data`.

The second and the third have a way back, and nothing that was typed is lost by it. Whoever goes back once there is a passcode is signed in as the owner, and one that is chosen again takes the first one's place.

It ends on the blank page, with the cursor on it. Setup is closed to everyone but the owner after that. Everything it asks can also be set by the server's environment (`docs/configuration.md`) or through the API (spec 22).

## The demo

- **Demo mode is the whole app on invented things, under `/demo`.** It is opened with a key in Settings, or at `/demo`, and lasts in that tab until it is left or the tab is closed: every other address of the app leads to the same one under `/demo`. Feed opened anew is always the journal, so that a thought is never printed into the demo by mistake.
- **Its pages are the live ones to the point.** Nothing on a page moves, shrinks, makes room, reads differently or is missing because it is the demo, and no style of the app asks whether it is. What is the demo's own (the sign, the list of the journeys, the bar) only floats over the page, and all of it **collapses to one dot**.
- **The dot** is 20 px wide, in the margin at the right edge that every page has, 29% down: there is nothing under it, and the sign beside it is clear of what rides on a phone's keyboard. What takes a finger is that margin's whole width and 72 px of its height. It is the same dot at the same place for the sign and for the bar, where the line is a ring in it.
- A journey that is loaded again in the middle goes on from the beginning of the part that it was in: the invented world is made anew with the page.
- A small **sign**, _Demo · Journeys · Exit_, says that this is the demo and leads out of it. It opens out of the dot as the demo begins, and goes back into it at the first touch or letter on the page, with its own key, or with Escape, which then does nothing else; after that it is opened by a touch on the dot, or with _Open_ at _Demo mode_ in the settings. Where the demo's passcode is asked for, the sign says it, at the head of the page and for as long as it is asked for. Left, the owner is in their journal, and is asked for the passcode first if the lock is on: whoever it was shown to has the device in their hand.
- **The journeys** play all of Feed by themselves, like a film: nine walks through the app, one after another. Each begins where somebody would, gets everywhere by pressing what is on the page, and never jumps; what goes wrong in life goes wrong on the way. Everything Feed can show is in one of them by day (setting up and each way it goes wrong, the empty pages, writing, a day's paper, a story, the other papers, a search, the back page, no signal, a full device, a server that refuses, being signed out, a new phone, two devices, every setting and the page behind it, the lock, bringing in and taking out, the connection), and all of the look again by night. A screen, a movement or a message is given its moment in the same pull request. _Journeys_ on the sign opens the list: _Play all_, _Go on with_ the one that was stopped, from the part it was in, and each by its number, name and one line.
- **A journey is in the viewer's own day or night**, on every frame from the press on: the sheet with its name, the page that is opened under it, and what comes after. The two that are of the night (_By night_, _A first night_) are dark, and so is what is told of the other edition; after them it is as it was.
- A journey is slow enough to follow: a line says what is about to happen, there is time to read it, then it happens, then it is left to be looked at. A dot shows where a finger presses, and a keyboard comes up as a phone's would. It never waits for the owner.
- **Each journey is cut into four to eight parts with names**, and **the bar** has the keys of a music player for them: the journey before, the part before, stand still, the next part, the next journey. Back is the one before in the first three seconds, and after that the beginning of this one. Under the keys is **the line**: a piece for each part, as long as the part really takes, filling with the time and never in steps. A touch on a piece goes there; drawn along the line, a finger is told the name of the part under it, and let go it goes there.
- **The bar has two forms.** Open it is 386 px wide on a phone, and 420 in the middle of a computer's page. Collapsed it is the dot, with the line as a ring in it; it opens again at a touch, and has a small sign in it while everything stands still. From one to the other the box shrinks while the line curls up, in half a second; at once for whoever asked for less motion. It keeps its form from one page to the next.
- **Going to a part really brings the app there**: everything before it is done, at once and unseen, under a sheet with the part's name. (What leaves nothing behind, such as an export, is passed over.) At the start of a journey the sheet has the journey's name, which one it is and what it is about. It takes under a second on a phone or a computer of today for most parts; the longest are those that need all ten years on the device.
- **A touch anywhere on the page has all of it stand still**, in the middle of a movement as well, with _Touch to go on_ at the foot; another goes on. The space bar is a touch, and no other key reaches the app while a journey plays.
- **The door on the bar ends it**: one is where it was, in the demo, with everything to press.
- Everything in it is the real thing: the same pages and the same sync, with an invented server, network and map around them in the browser. Nothing is sent, and **nothing of the owner's is read or changed**, on their device or on their server: the page cannot ask the API for anything, and what the device keeps for the demo is kept in the tab.
- **`/demo` and `/api` are all that has to be open.** Every file a page is made of is under `/demo` too, and so is what the service worker fetches. So a gate in front of the app (Cloudflare Access and the like) can leave out those two paths and close everything else: the demo works for anybody, a program with a token or a phone with a session reaches the API, and an app on a Home Screen goes on getting new editions when the gate's own session has run out.
- On a Home Screen the demo is an app of its own, _Feed demo_, beside the journal's.
- `FEED_DEMO_ONLY=true` turns a whole instance into the demo, for previews of pull requests on a public repository: every address leads to the same one under `/demo`, there is no way out, the health check reports `"mode": "demo"`, and every other API route answers 404 with the code `demo_only`.

## Supabase

Supabase cloud or self-hosted. Every object is prefixed `fd_` and guarded by row level security, so the project can be shared with other apps.

## Watching and backing up

- `/api/v1/health` answers `{ "status", "mode", "checks" }`: `ok`, or `degraded` when Supabase cannot be reached, migrations are waiting, or the jobs have stopped. A monitor that looks for `"status":"ok"` is enough.
- Everything that matters is in Postgres and in `/data` (configuration and secrets). A device's store is a mirror and not a backup, except for what it has not sent yet.

## Acceptance criteria

- [x] The image builds for both architectures, does not run as root, passes its health check, and keeps `/data` over a restart. (`tests/image.toml`)
- [x] A new server is taken from nothing to a page to write on; a wrong value says which it is; the configuration is encrypted; setup closes. (`tests/e2e/setup.spec.ts`)
- [x] What setting up says of a Supabase that fails, in each way it can. (`tests/e2e/stand-ins.spec.ts`)
- [x] `FEED_DEMO_ONLY=true`: no setup, no Supabase, the demo. (`tests/e2e/demo-only.spec.ts`; `tests/image.toml`)
- [x] In demo mode nothing is asked for outside `/demo`, and nothing of the owner's is shown, taken out or changed; a lock that is on asks when it is left; every journey plays to its end without missing a step, gets to each of its parts, and stands still at a touch. (`tests/e2e/demo.spec.ts`)
- [x] Every text the app can show and every movement is in a journey, on a phone and on a computer; what is not has its reason written down. (`tests/e2e/shown.spec.ts`, `tests/support/unshown.ts`)
- [x] A page of the demo is where the live one is, to the point, and there is nothing under the dot. (`tests/e2e/pwa.spec.ts`; `tests/unit/demo-bar.test.ts`)
- [x] A journey keeps the viewer's day or night on every frame. (`tests/e2e/demo.spec.ts`)
- [x] Each part of the line is as long as it takes; the bar moves nothing of the page; its keys go back as a music player's do. (`tests/e2e/demo.spec.ts`; `tests/unit/demo-bar.test.ts`)
- [x] With everything but `/demo` and `/api` shut, the app opens, syncs and keeps itself for offline. (`tests/e2e/demo.spec.ts`)
- [x] The health check's states. (`tests/unit/health.test.ts`; `tests/e2e/health.spec.ts`)
