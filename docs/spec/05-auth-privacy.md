# 05 — Auth and privacy

## Sign-in

Stellar's model, renamed:

- The setup wizard (`/setup`) connects a Supabase, prepares its database and asks for a **passcode**: six to twelve digits, and nothing else. It creates one hidden Supabase user (`owner@feed.local`) whose random password is kept only in the encrypted configuration. Setup's routes are open until setup is finished and are the owner's after that.
- **A passcode from before** could be a phrase. One of those lets its owner in once more, wherever a passcode is asked for, and a passcode is chosen then, before anything else. A device that is signed in stays signed in.
- `POST /api/v1/auth/passcode` checks the passcode (argon2id, 19 MiB, 2 passes) and signs the hidden user in; `POST /api/v1/auth/passkey` does the same after a passkey. The page gets a short-lived access token from `GET /api/v1/auth/session` and keeps it in memory (and hands it to the sync worker).
- **The server keeps the browsers' sessions.** A browser has a random key in an httpOnly, `SameSite=Lax` cookie (`fd-auth`), which stays the same for as long as it is signed in. The newest refresh token that goes with it is on the server, in `/data/sessions.json`, encrypted like the configuration and found by the SHA-256 of the key. So a browser that misses an answer, or that comes back with an older cookie jar, is still signed in, and so it is after the server was started again. The access tokens are held in memory and renewed when less than five minutes are left, one at a time.
- **Only the auth server ends a session**, by saying that it is over (its refresh token or session is unknown, spent or expired). A limit it has reached, a gateway that answers for it, or no answer at all is a reason to ask again later: the browser stays signed in and the cookie stays.
- The sign-in screen (`/signin`) is the page of the lock. So that it can draw itself, `GET /api/v1/setup/state` says how many digits the passcode has, and the ids of the passkeys for the address it is asked at; nothing else about either is told.
- **API tokens** are for other programs (the iOS Shortcut). The owner makes one while signed in; it is `fd_` and 43 random characters, shown once, and only its SHA-256 is kept (`fd_api_tokens`, a column the owner's own database role cannot read). A caller with a token acts as the owner through a session the server holds, so row level security applies to it as to the app. A token cannot make tokens. Tokens are not ended by "Sign out everywhere"; each is revoked by itself.
- Five wrong passcodes lock sign-in for everyone (30 s, doubling, 1 h cap, forgotten after a quiet day, persisted in `/data/lockout.json`; a file that cannot be read locks), since the page and its API are open to the internet. Checks of the passcode go one at a time, so five attempts are five however they arrive. The page says how long, and counts down. A passkey, and a device that is signed in, go on working meanwhile.
- Limits, per address and per minute: 600 requests of all the API together, 30 tries of the passcode, 40 calls to setup, 120 to the session endpoint, 30 with a token that is not accepted. Over a limit the answer is 429 with `Retry-After`.
- A session that has ended stops working at once: every call with a session is asked about at the auth server. Signing one device out deletes its row in `auth.sessions`, which needs a way in to the database (the Postgres connection string, or the pg-meta endpoint of a self-hosted Supabase); without one the answer says so, and "Sign out everywhere" remains.
- A write that relies on the cookie and comes from another site's page is refused (its `Origin` is not this app's).
- `RESET_PASSCODE=true` (or `1`) clears the passcode on boot. Every page then leads to the passcode step of setup; choosing a new one re-keys the hidden user and ends every session (signs out every device). Thoughts are not touched, and passkeys stay.
- **What an API token may not do**: sign anybody in or out, change the passcode, see or change the passkeys, make or stop tokens. The answer is 403.

## The device lock

The installed app holds the whole archive offline, so a phone left unlocked on a table must not open straight into it.

- **The lock**, which is the sign-in's page as well, **has no words**: a picture, a square for each digit, a pad of keys, and _Use a passkey_ under them for whoever has one at this address. The picture is a newspaper stand that is not open yet, with a cat asleep on the morning's papers: its shutter goes up a little with each digit, and all the way when they are right. On a computer it has the left of the page and the keys the right. The last digit sends the passcode; there is no key for that, here or anywhere. A wrong one shakes the squares, which are empty again, and _Not that one._ stands under them; a right one opens the page out of the squares. It is on the paper of the day. It is shown when the app is opened or comes back to the screen after being away longer than the lock timeout (at once, 1 min, 5 min, 1 h, never). It is off until the owner switches it on in Settings, and then five minutes. A launch counts as coming back: iOS reloads an installed app often, and a launch a few seconds after the last one does not ask again. "At once" asks at every launch. While the app is open on screen it notes the time every quarter minute, and when it leaves the screen or is closed, so that the rule can be applied by the device alone.
- **Before the first paint.** The rule is applied by a short script at the top of the page, from two values in `localStorage`, so a locked app shows the lock from the first frame and an open one shows its page with no wait. What the device keeps is described in `apps/web/lib/client/lock.ts`.
- **Offline unlock**: on sign-in the device makes a local verifier: an argon2id hash of the passcode with a salt of its own (32 MiB, 2 passes, in WebAssembly, in a worker so the main thread is never held; budget 250 ms, spec 17). The lock screen checks the verifier locally, so unlocking works offline and never waits on the network. A device nobody has signed in on has no verifier and no lock.
- **Wrong passcodes** are counted by the device as the server counts them: four are free, the fifth costs 30 seconds, each one after that twice as long, up to an hour. The wait survives closing the app.
- **A changed passcode.** Each passcode has a number. A device that is open and online compares the server's number with its verifier's; when they differ, its next unlock is checked by the server (which needs the network that once) and makes a new verifier. Until the device has heard, the old passcode opens its lock, and only its lock.
- **Passkeys** (Face ID, Touch ID, a security key) are optional, and never the only way in: the keypad always comes first, and the passcode always works. One is offered after a passcode has been chosen, with _Not now_, and they are listed, added and removed on the passcode's page in Settings. A passkey is of the address it was made at (the browser's rule), and a browser gives none to a page without HTTPS or at a bare number. The server checks the signature with `@simplewebauthn/server`; what it keeps of a passkey is in the encrypted configuration. On the lock of an app the browser asks for one of the same passkeys with no signal, and its word is enough: the lock is a screen before what the device holds already.
- **Choosing one** is done on the squares it is then asked for with: a new one of six digits or more ("Longer" adds a square, up to twelve), and that one once more; and before them, where there is one already, the one it is now. The squares turn over between the three. The device checks the one now against its own verifier and counts wrong ones as the lock does.
- While locked, nothing of the archive is rendered: the sheets are taken out of the page, not hidden, and so is a draft (the DOM holds no thought text). Where there is a lock, a blank sheet covers the app as soon as it hears that it left the screen, so that nothing is seen of it on the way back to the lock. (iOS 26 takes its picture for the app switcher a moment earlier: what was on the screen can be in that. ARCHITECTURE.md § Outside programs.)
- The lock is a privacy screen, not encryption: the data at rest is protected by the phone's own encryption. The passcode's page in Settings says so.

## What leaves the server

Thought text never leaves the owner's server and Supabase, in any configuration; no language model reads it, and there is no setting that would let one. Features that contact a third party are off until switched on, and Settings says plainly what each sends:

| Feature                          | Sends                                                                                                | Default |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- | ------- |
| Closer names of places (spec 10) | Coordinates to the configured geocoder (Nominatim by default), from the server, never from the phone | Off     |
| Weather (spec 10)                | Coordinates rounded to 0.1° and a date to Open-Meteo, from the server                                | Off     |

## Other rules

- No analytics, no third-party scripts, fonts or images at runtime.
- `Content-Security-Policy` on every page and API answer, naming no origin but the app itself and the configured Supabase (`connect-src`, over HTTP and WebSocket). Scripts and styles written into the page are allowed (`'unsafe-inline'`): Next starts a page with inline scripts, and a nonce for each would mean that no page could be a static shell kept for offline. On every answer, files included: `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Strict-Transport-Security`, and `Permissions-Policy` allowing only geolocation (self).
- Signing out deletes the local store, the outbox, the verifier and the caches. It is asked first, and says how many changes have not been sent and would be lost. It is done at once, with no signal as well: then the server is told as soon as it can be, and until it knows, the device keeps itself out (`fd-left`), whatever its cookie would open.
- Devices are listed in Settings with when each was last seen; any can be signed out; "Sign out everywhere" re-keys.

## In Settings

- **Night edition** (`fd_settings.theme`: as the system, day, night) follows the device until it is switched by hand. It is on the page at once, and kept on the device (`localStorage`, `fd-theme`), where a script in the page's head reads it before the first paint, so that a page opened at night is never day for a frame.
- **Lock** switches the lock on and off; how soon it asks (`lock_after_s`: at once, a minute, five minutes, an hour) is on the passcode's page. The device's own lock takes it at once, and other devices when they next hear from the server.
- **Changing the passcode** asks for the passcode now and then for the new one, twice. On success this device's own verifier is made anew from the new passcode, so its lock works with no network; every other device learns it from the server at its next unlock.
- **Signed-in devices** are listed with when each was last seen; any but this one can be signed out there, and "sign out everywhere" ends every session and takes the journal off this device as signing out does. Signing one device out needs the Postgres connection string, as before; without it Settings says so. Each of these is asked first.

## Acceptance criteria

- [x] Passcode sign-in, wrong-passcode lockout and its persistence across restart, `RESET_PASSCODE` (e2e + unit). (`tests/e2e/auth.spec.ts`, `tests/e2e/restart.spec.ts`, `tests/e2e/setup.spec.ts`; `tests/unit/server.test.ts`)
- [x] A browser that heard nothing for as long as it was signed in, one with a cookie from before, and one whose Supabase answers with a limit or a gateway's error stay signed in. (`tests/e2e/restart.spec.ts`)
- [x] Lock screen appears on launch and after the timeout; unlocks offline (e2e with the network off); while locked the DOM holds no thought text (e2e assertion). (`tests/e2e/lock.spec.ts`; `tests/unit/lock.test.ts`; its time: `tests/perf/demo.spec.ts`)
- [x] Signing out says what has not been sent, then clears IndexedDB, the caches and the verifier (e2e). (`tests/e2e/settings.spec.ts` "the devices that are signed in are listed", "signing out asks first")
- [x] With all optional features off, a full e2e session makes no request to any origin but the app and Supabase (network log assertion). (the third-party invariant after every e2e test, `tests/e2e/support/invariants.ts`)
- [x] With no signal the device is cleared at once, stays shut, and tells the server when there is signal. (`tests/e2e/settings.spec.ts` "signing out with no signal")
- [x] Six to twelve digits; a phrase from before lets its owner in once more. (`tests/e2e/auth.spec.ts`, `tests/e2e/settings.spec.ts`; `tests/unit/server.test.ts`)
- [x] A passkey is added, signs in while passcodes have to wait, opens the lock with no signal, and is removed; no token comes near them. (`tests/e2e/passkeys.spec.ts`)
- [x] API tokens: create (shown once), use, revoke (e2e). (`tests/e2e/auth.spec.ts` "an API token is shown once")
- [x] CSP and headers present on every response (e2e). (`tests/e2e/auth.spec.ts` "the policy and the other headers")
