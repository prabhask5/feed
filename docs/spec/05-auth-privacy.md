# 05 — Auth and privacy

## Sign-in

Stellar's model, renamed:

- The setup wizard creates one hidden Supabase user (`owner@feed.local`, random password kept only in the encrypted config) and asks for a **passcode** (6+ digits, or a phrase).
- `POST /api/v1/auth/passcode` checks it (argon2id) and signs the hidden user in. Web/PWA: the refresh token lives only in an httpOnly cookie (`fd-auth`); the page gets a short-lived access token from `GET /api/v1/auth/session` and keeps it in memory (and hands it to the sync worker). API clients (the iOS Shortcut) use long-lived API tokens created in Settings, shown once, revocable.
- Five wrong passcodes lock sign-in globally (30 s, doubling, 1 h cap, persisted in `/data/lockout.json`); a per-IP limiter covers auth and setup.
- `RESET_PASSCODE=true` clears the passcode on boot and re-keys the hidden user (signs out every device).

## The device lock

The installed app holds the whole archive offline, so a phone left unlocked on a table must not open straight into it.

- **Lock screen**: a passcode pad drawn as a little combination lock or a stamped keypad (design milestone). Shown on launch and after the app was in the background longer than the lock timeout (Settings: immediately, 1 min, 5 min, 1 h, never; default 5 min).
- **Offline unlock**: on sign-in the device stores a local verifier (argon2id hash of the passcode with a device salt, parameters tuned to ≤ 250 ms on an iPhone 13-class device). The lock screen checks the verifier locally, so unlocking works offline and never waits on the network. Changing the passcode updates every device's verifier at its next sync; until then the old one works locally only.
- **Face ID**: WebAuthn platform authenticator as an optional unlock (where the PWA supports it), falling back to the passcode.
- While locked, nothing of the archive is rendered (the DOM holds no thought text) and the app switcher snapshot shows only the paper cover.
- The lock is a privacy screen, not encryption: the data at rest is protected by the phone's own encryption. This is stated in Settings.

## What leaves the server

Thought text never leaves the owner's server and Supabase, in any configuration; there is no language-model feature (spec 14). Features that contact a third party are off until switched on, and Settings says plainly what each sends:

| Feature                    | Sends                                                                                                | Default |
| -------------------------- | ---------------------------------------------------------------------------------------------------- | ------- |
| Place refinement (spec 10) | Coordinates to the configured geocoder (Nominatim by default), from the server, never from the phone | Off     |
| Weather (spec 10)          | Coordinates rounded to 0.1° and a date to Open-Meteo, from the server                                | Off     |
| Web push (spec 13)         | A generic notification text through the platform push service; never thought text                    | Off     |

Embeddings (spec 14) run inside the container and send nothing.

## Other rules

- No analytics, no third-party scripts, fonts or images at runtime.
- `Content-Security-Policy` with no third-party origins except the configured Supabase; `Referrer-Policy: no-referrer`; `Permissions-Policy` allowing only geolocation (self).
- Signing out deletes the local store, the outbox (after offering to wait for unsent thoughts), the verifier and the caches.
- Devices are listed in Settings with last seen time; any can be revoked; "Sign out everywhere" re-keys.

## Acceptance criteria

- [ ] Passcode sign-in, wrong-passcode lockout and its persistence across restart, `RESET_PASSCODE` (e2e + unit).
- [ ] Lock screen appears on launch and after the timeout; unlocks offline (e2e with the network off); while locked the DOM holds no thought text (e2e assertion).
- [ ] Sign-out with unsent thoughts offers to wait, then clears IndexedDB, caches and verifier (e2e).
- [ ] With all optional features off, a full e2e session makes no request to any origin but the app and Supabase (network log assertion).
- [ ] API tokens: create (shown once), use, revoke (e2e).
- [ ] CSP and headers present on every response (e2e).
