# 16 — PWA and iPhone

The Home Screen app on an iPhone is the primary experience. It must feel native: instant, no browser chrome, no bounce glitches, no white flashes.

## Install and shell

- Web app manifest: `display: standalone`, name "Feed", icon drawn with the toolkit (a small sketchbook with a pencil), maskable variants, theme colours per theme; iOS launch images for sixteen iPhone and iPad screens (`apps/web/lib/pwa/screens.ts`), by day and by night, baked from the same drawing by `pnpm bake`.
- An install hint (a sticky note) shows only in iOS Safari outside the installed app, once, dismissible.
- `viewport-fit=cover`, safe areas via `env(safe-area-inset-*)` variables only; paper is full-bleed under the insets, content respects them. `dvh/svh`, never `100vh`.
- The keyboard: the composer stays visible above the iOS keyboard (visualViewport), with no scroll jump when it opens or closes.
- No rubber-band reveal of a white background: the document background is the paper.

## Service worker

- Precaches the shell (all routes' static shells, fonts, the critical paper tile) on install; the rest of the baked art, the geocoder data and the map tiles in the background after first launch.
- Pages and files are answered from the device first. One cache holds one build (`feed-<build id>`): the shell of every page, every file of the build, the fonts, the workers, the icons and the page's paper. A new build is a new worker with a new cache; it waits until every window of the old one has closed and is in place on the next launch (never mid-session), announced by a sticky note ("a fresh edition is ready"). There is no other revalidation, so a page and its files always belong to the same build. A page that redirects is not kept. A request that is neither kept nor reachable gets a 504, not an error thrown at the page.
- **The page that installed the worker is served by it too.** On activating, the worker takes the pages that are open (`clients.claim()`). Without it, the first page went past the worker for as long as it stayed open, and with no network could not fetch the code of a screen not yet opened: Settings, on a first launch, in WebKit. This is safe because an edition activates only when no page of an older one is open. The journal also fetches the code of Settings and the trash once it is at rest, so both open at once.
- The worker is `apps/web/sw/sw.ts`, bundled by `apps/web/scripts/build-sw.mjs` after `next build`, and registered a second and a half after `load`.
- Never caches Supabase or API responses; data lives in IndexedDB.
- Push handling for nudges (spec 13).

## iOS specifics

- Storage: persistence is asked for when the first thought is stamped; Settings shows the storage used and whether it is persistent. If iOS evicts the store (rare for Home Screen apps), the next launch re-syncs from the server automatically; unsent outbox entries are the only data at risk, which is why the outbox is flushed eagerly whenever online.
- Haptics: the native switch trick on iOS (as in Stellar) for the stamp, riffle landing and errors; `navigator.vibrate` elsewhere; nothing simulated where neither exists.
- Geolocation, push and Pencil behaviours in the Home Screen app are verified on a real device and written in ARCHITECTURE.md § Outside programs.
- Status bar tap scrolls to top; the system back swipe works on pushed screens.

## Acceptance criteria

- [x] Lighthouse PWA installability checks pass; manifest and splash screens present for every listed size (unit + e2e). (the checks Lighthouse made, as tests: `tests/unit/pwa.test.ts`; `tests/e2e/pwa.spec.ts` "the page says it is an app")
- [x] The full app works offline after one online launch: every screen opens and every local feature works with the network off (e2e suite in offline mode). (`tests/offline/journal.spec.ts`, on every screen there is so far)
- [x] A new deployment activates on the next launch, not mid-session (e2e with two builds). (`tests/e2e/pwa.spec.ts` "a new edition waits")
- [x] Safe areas: layouts correct with simulated insets on every screen. (The styles read the two insets through `--inset-top` and `--inset-bottom`; `tests/visual/screens.spec.ts` "insets" draws every design screen on the phone with an iPhone's 59 and 34 points, checks that nothing written or pressed is under them, and holds the pictures `*-insets-visual-phone.png`. That a real iPhone's insets are those is not measured: ARCHITECTURE.md § Outside programs.)
- [x] Composer stays above the keyboard with no jump (WebKit iPhone e2e with visualViewport resize). (`tests/e2e/composer.spec.ts` "the keyboard coming up and going away moves nothing", on both iPhone projects. Playwright has no keyboard to raise: it is played by the window growing shorter, which is what a keyboard does to a page. The composer is at the top of the page, so it is above any keyboard; on a real iPhone this is the owner's to see)
