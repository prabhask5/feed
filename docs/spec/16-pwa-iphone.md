# 16 — PWA and iPhone

The Home Screen app on an iPhone is the primary experience. It must feel native: instant, no browser chrome, no bounce glitches, no white flashes.

## Install and shell

- Web app manifest: `display: standalone`, name "Feed", icon drawn with the toolkit (a small sketchbook with a pencil), maskable variants, theme colours per theme; iOS splash screens for every current device size generated from the same art (both themes).
- An install hint (a sticky note) shows only in iOS Safari outside the installed app, once, dismissible.
- `viewport-fit=cover`, safe areas via `env(safe-area-inset-*)` variables only; paper is full-bleed under the insets, content respects them. `dvh/svh`, never `100vh`.
- The keyboard: the composer stays visible above the iOS keyboard (visualViewport), with no scroll jump when it opens or closes.
- No rubber-band reveal of a white background: the document background is the paper.

## Service worker

- Precaches the shell (all routes' static shells, fonts, the critical paper tile) on install; the rest of the baked art, the geocoder data and the map tiles in the background after first launch.
- Pages: cache-first with background revalidation; a new version activates on the next launch (never mid-session), announced by a small sticky note ("a fresh edition is ready").
- Never caches Supabase or API responses; data lives in IndexedDB.
- Push handling for nudges (spec 13).

## iOS specifics

- Storage: request persistence; Settings shows the storage used and whether it is persistent. If iOS evicts the store (rare for Home Screen apps), the next launch re-syncs from the server automatically; unsent outbox entries are the only data at risk, which is why the outbox is flushed eagerly whenever online.
- Haptics: the native switch trick on iOS (as in Stellar) for the stamp, riffle landing and errors; `navigator.vibrate` elsewhere; nothing simulated where neither exists.
- Geolocation, push and Pencil behaviours in the Home Screen app are verified on a real device and written in CLAUDE.md §5.
- Status bar tap scrolls to top; the system back swipe works on pushed screens.

## Acceptance criteria

- [ ] Lighthouse PWA installability checks pass; manifest and splash screens present for every listed size (unit + e2e).
- [ ] The full app works offline after one online launch: every screen opens and every local feature works with the network off (e2e suite in offline mode).
- [ ] A new deployment activates on the next launch, not mid-session (e2e with two builds).
- [ ] Safe areas: layouts correct with simulated insets on every screen (visual baselines with inset classes, as in Stellar).
- [ ] Composer stays above the keyboard with no jump (WebKit iPhone e2e with visualViewport resize).
