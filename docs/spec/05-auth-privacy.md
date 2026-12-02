# 05 — Auth and privacy

## Sign-in

Stellar's model, renamed:

- The setup wizard (`/setup`) connects a Supabase, prepares its database and asks for a **passcode**: six or more digits, or a phrase of six or more characters (at most 128). It creates one hidden Supabase user (`owner@feed.local`) whose random password is kept only in the encrypted configuration. Setup's routes are open until setup is finished and are the owner's after that.
- `POST /api/v1/auth/passcode` checks the passcode (argon2id, 19 MiB, 2 passes) and signs the hidden user in. The refresh token lives only in an httpOnly, `SameSite=Lax` cookie (`fd-auth`); the page gets a short-lived access token from `GET /api/v1/auth/session` and keeps it in memory (and hands it to the sync worker). The server keeps each browser's current session in memory and refreshes it only when less than five minutes are left, so a page load does not spend a refresh; refreshes go one at a time, and a second tab asking with the token that was just replaced is given its replacement.
- The sign-in screen (`/signin`) is the passcode pad. So that it can draw itself, `GET /api/v1/setup/state` says whether the passcode is digits, and then how many (up to twelve), or a phrase; nothing else about it is kept outside its hash.
- **API tokens** are for other programs (the iOS Shortcut). The owner makes one while signed in; it is `fd_` and 43 random characters, shown once, and only its SHA-256 is kept (`fd_api_tokens`, a column the owner's own database role cannot read). A caller with a token acts as the owner through a session the server holds, so row level security applies to it as to the app. A token cannot make tokens. Tokens are not ended by "Sign out everywhere"; each is revoked by itself.
- Five wrong passcodes lock sign-in for everyone (30 s, doubling, 1 h cap, forgotten after a quiet day, persisted in `/data/lockout.json`; a file that cannot be read locks). Checks of the passcode go one at a time, so five attempts are five however they arrive. The screen says how long to wait once; nothing counts down.
- Limits, per address and per minute: 600 requests of all the API together, 30 tries of the passcode, 40 calls to setup, 120 to the session endpoint, 30 with a token that is not accepted. Over a limit the answer is 429 with `Retry-After`.
- A session that has ended stops working at once: every call with a session is asked about at the auth server. Signing one device out deletes its row in `auth.sessions`, which needs a way in to the database (the Postgres connection string, or the pg-meta endpoint of a self-hosted Supabase); without one the answer says so, and "Sign out everywhere" remains.
- A write that relies on the cookie and comes from another site's page is refused (its `Origin` is not this app's).
- `RESET_PASSCODE=true` clears the passcode on boot. Every page then leads to the passcode step of setup; choosing a new one re-keys the hidden user and ends every session (signs out every device). Thoughts are not touched.

## The device lock

The installed app holds the whole archive offline, so a phone left unlocked on a table must not open straight into it.

- **Lock screen**: the passcode pad of the sign-in screen, on the paper cover. It is shown when the app is opened or comes back to the screen after being away longer than the lock timeout (at once, 1 min, 5 min, 1 h, never; default 5 min). A launch counts as coming back: iOS reloads an installed app often, and a launch a few seconds after the last one does not ask again. "At once" asks at every launch. While the app is open on screen it notes the time every quarter minute, and when it leaves the screen or is closed, so that the rule can be applied by the device alone.
- **Before the first paint.** The rule is applied by a short script at the top of every journal page, from two values in `localStorage`, so a locked app shows its cover from the first frame and an open one shows its page with no wait. What the device keeps is described in `apps/web/lib/client/lock.ts`.
- **Offline unlock**: on sign-in the device makes a local verifier: an argon2id hash of the passcode with a salt of its own (32 MiB, 2 passes, in WebAssembly, in a worker so the main thread is never held; budget 250 ms, spec 17). The lock screen checks the verifier locally, so unlocking works offline and never waits on the network. A device nobody has signed in on has no verifier and no lock.
- **Wrong passcodes** are counted by the device as the server counts them: four are free, the fifth costs 30 seconds, each one after that twice as long, up to an hour. The wait survives closing the app.
- **A changed passcode.** Each passcode has a number. A device that is open and online compares the server's number with its verifier's; when they differ, its next unlock is checked by the server (which needs the network that once) and makes a new verifier. Until the device has heard, the old passcode opens its lock, and only its lock.
- **Face ID / Touch ID**: a WebAuthn passkey of the device's own platform authenticator, with user verification required. It is offered once, the first time the passcode opens the lock on a device that can have one, and from then on the pad has a key for it. The passkey is checked by the device and by nobody else: like the verifier, it opens the privacy screen and nothing more. The passcode always works.
- While locked, nothing of the archive is rendered: what the journal's pages draw is taken out of the page, not hidden (the DOM holds no thought text). Whenever the app leaves the screen the cover goes on at once, locked or not, so the app switcher snapshot shows only the paper cover.
- The lock is a privacy screen, not encryption: the data at rest is protected by the phone's own encryption. This is stated in Settings.

## What leaves the server

Thought text never leaves the owner's server and Supabase, in any configuration; there is no language-model feature (spec 14). Features that contact a third party are off until switched on, and Settings says plainly what each sends:

| Feature                    | Sends                                                                                                                                 | Default |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Place refinement (spec 10) | Coordinates to the configured geocoder (Nominatim by default), from the server, never from the phone                                  | Off     |
| Weather (spec 10)          | Coordinates rounded to 0.1° and a date to Open-Meteo, from the server                                                                 | Off     |
| Web push (spec 13)         | An empty push through the browser's push service, and a contact address for it; no text at all, the words of the nudge are in the app | Off     |

Embeddings (spec 14) run inside the container and send nothing.

## Other rules

- No analytics, no third-party scripts, fonts or images at runtime.
- `Content-Security-Policy` on every page and API answer, naming no origin but the app itself and the configured Supabase (`connect-src`, over HTTP and WebSocket). Scripts and styles written into the page are allowed (`'unsafe-inline'`): Next starts a page with inline scripts, and a nonce for each would mean that no page could be a static shell kept for offline. On every answer, files included: `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Strict-Transport-Security`, and `Permissions-Policy` allowing only geolocation (self).
- Signing out deletes the local store, the outbox (after offering to wait for unsent thoughts), the verifier and the caches.
- Devices are listed in Settings with last seen time; any can be revoked; "Sign out everywhere" re-keys.

## As built: this device and the passcode, in Settings

- **The theme** (`fd_settings.theme`: as the system, day, night) is chosen in Settings. It is set on the page at once, and kept on the device (`localStorage`, `fd-theme`) where a script in the page's head reads it before the first paint, so that a page opened at night is never day for a frame. Chosen on another device, it is this device's the next time Settings is opened here.
- **How soon the app locks** (`lock_after_s`: at once, a minute, five minutes, an hour, never) is chosen in Settings; the device's own lock takes it at once, and other devices when their Settings is next opened. Settings says there that the lock is a privacy screen and not encryption.
- **Changing the passcode** asks for the passcode now, the new one, and the new one again. On success this device's own verifier is made anew from the new passcode, so its lock works with no network; every other device learns it from the server at its next unlock.
- **Signed-in devices** are listed with when each was last seen; any but this one can be signed out there, and "sign out everywhere" (asked twice) ends every session and takes the journal off this device as signing out does. Signing one device out needs the Postgres connection string, as before; without it Settings says so.

## Acceptance criteria

- [x] Passcode sign-in, wrong-passcode lockout and its persistence across restart, `RESET_PASSCODE` (e2e + unit). (`tests/e2e/auth.spec.ts`, `tests/e2e/restart.spec.ts`, `tests/e2e/setup.spec.ts`; `tests/unit/server.test.ts`)
- [x] Lock screen appears on launch and after the timeout; unlocks offline (e2e with the network off); while locked the DOM holds no thought text (e2e assertion). (`tests/e2e/lock.spec.ts`; `tests/unit/lock.test.ts`; `tests/perf/lock.spec.ts`)
- [x] Sign-out with unsent thoughts offers to wait, then clears IndexedDB, caches and verifier (e2e). (`tests/e2e/sync.spec.ts` "signing out with thoughts not yet sent")
- [x] With all optional features off, a full e2e session makes no request to any origin but the app and Supabase (network log assertion). (the third-party invariant after every e2e test, `tests/e2e/support/invariants.ts`)
- [x] API tokens: create (shown once), use, revoke (e2e). (`tests/e2e/auth.spec.ts` "an API token is shown once")
- [x] CSP and headers present on every response (e2e). (`tests/e2e/auth.spec.ts` "the policy and the other headers")
