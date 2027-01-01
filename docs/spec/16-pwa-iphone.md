# 16 — PWA and iPhone

The Home Screen app on an iPhone is the primary experience. It must feel native: instant, no browser chrome, no bounce glitches, no white flashes.

## Install and shell

- Web app manifest: `display: standalone`, name "Feed", icons, and iOS launch images for sixteen iPhone and iPad screens (`apps/web/lib/pwa/screens.ts`), by day and by night, all drawn by `pnpm icons`. The colour of the browser's own bars is the paper's, and changes with the sheet.
- **The icon** is the edition itself: two sheets of paper with the F of the name, and nothing behind it. It has two drawings, for the day and for the night (`scripts/icon/`), which every file is made from. On a Home Screen and in the manifest it is the night drawing on plain black, since black is what iOS puts behind an icon that lets something through; its square is 84% of the width there, and 66% where a launcher may cut a circle. A browser's tab has the drawing alone, the one for the browser's own day or night. A picture that changes gets another name, so that nobody goes on with the old one.
- How Feed is kept on the Home Screen is said once, in a message, and only in Safari on an iPhone or an iPad.
- `viewport-fit=cover`, safe areas via `env(safe-area-inset-*)` variables only; paper is full-bleed under the insets, what is written and pressed keeps clear of them. `dvh`/`svh`, never `100vh`.
- The keyboard: what is written, and the key that prints it, stay above it (`lib/edition/keyboard.ts`, from `visualViewport`), and nothing jumps when it comes or goes.
- One size, and upright: no finger zooms the page, and a phone on its side is asked to be turned, and takes nothing meanwhile: the keyboard goes, and nothing unseen is typed or pressed (`tests/e2e/upright.spec.ts`), as [Apps for one person](https://github.com/prabhask5/standards/blob/main/docs/one-person-apps.md) has it.
- For its first three frames an app from the Home Screen is the launch image's paper and nothing else, and then comes up out of it (`lib/pwa/launch.ts`). iOS (27.2) takes the image away as soon as a page has something in it, about 90 ms before that is shown, and shows black meanwhile. It asks for the launch image only where the page has `apple-mobile-web-app-capable` (iOS 26.5; the newer `mobile-web-app-capable` is not enough), once, as the app is put on the Home Screen.
- After the system's launch image Feed opens (spec 23), on the same paper, over a page that can be written on already.
- No rubber-band reveal of a white background: the document background is the paper.

## Service worker

- On install it keeps the page, the fonts and every file of the build, all fetched from under `/demo`, which is open even when a gate in front of the app is shut (spec 18). The list of places (spec 10) is kept the first time it is used.
- Pages and files are answered from the device first, and every address of the app with the one page (spec 02). One cache holds one build (`feed-<build id>`), so a page and its files always belong to the same one.
- **A new edition** is a new worker with a cache of its own. It waits. A message says _A new edition is ready._, and _Open it_ takes it at once, in that window; another that is open goes on with the code it has, which is kept for it, and says the same. Otherwise it is there the next time Feed is opened. It never comes in by itself under a thought being written. An app that is never closed asks for a new edition each time it comes back to the screen.
- The demo on a Home Screen has a worker and a cache of its own (`demo-<build id>`), for `/demo` alone.
- A request that is neither kept nor reachable gets a 504, not an error thrown at the page.
- **The page that installed the worker is served by it too.** On activating, the worker takes the pages that are open (`clients.claim()`). Without it, the first page went past the worker for as long as it stayed open, and with no network could not fetch the code of a screen not yet opened: Settings, on a first launch, in WebKit. This is safe because an edition activates only when no page of an older one is open, or when the owner took it, and then every page is loaded again. The code of every sheet is fetched once the blank page is at rest, so each opens at once.
- The worker is `apps/web/sw/sw.ts`, bundled by `apps/web/scripts/build-sw.mjs` after `next build`, and registered a second and a half after `load`.
- Never caches Supabase or API responses; data lives in IndexedDB.

## iOS specifics

- Storage: persistence is asked for when the first thought is printed. If iOS evicts the store (rare for Home Screen apps), the next launch re-syncs from the server automatically; unsent outbox entries are the only data at risk, which is why the outbox is flushed eagerly whenever online.
- Touch: a tick when a thought is printed and a firmer one when a passcode is wrong (`navigator.vibrate`), where there is such a thing. Safari on iOS has none for web apps.
- What geolocation, the keyboard and the insets do in the Home Screen app is seen on a real device and written in ARCHITECTURE.md § Outside programs.
- The system's own back swipe goes back a sheet.
- The strip behind the clock is always the colour of the paper on show. From iOS 27 its lower edge is soft and blurs the first points of the page: nothing stands there, and what is scrolled goes away in it.

## Acceptance criteria

- [x] Lighthouse PWA installability checks pass; manifest and splash screens present for every listed size (unit + e2e). (the checks Lighthouse made, as tests: `tests/unit/pwa.test.ts`; `tests/e2e/pwa.spec.ts` "the page says it is an app")
- [x] The full app works offline after one online launch: every screen opens and every local feature works with the network off (e2e suite in offline mode). (`tests/offline/journal.spec.ts`)
- [x] A new edition comes in when it is asked for or on the next launch, never by itself (e2e with two builds). (`tests/e2e/pwa.spec.ts` "a new edition waits")
- [x] Safe areas: nothing written or pressed is under an iPhone's insets. (The styles read them through `--inset-top` and `--inset-bottom`; the screens are compared with the design with an iPhone's 59 and 34 points set, `tests/board/screens.spec.ts`. That a real iPhone's insets are those is not tested.)
- [x] On an iPhone's Home Screen nothing stands in the first 34 points of the page. (`tests/e2e/pwa.spec.ts` "nothing stands in the soft edge". That it is sharp was seen on Apple's simulator.)
- [x] What is at the foot rides on the keyboard, and is as far from it as from everything else. (`tests/e2e/pwa.spec.ts` "what is at the foot rides". Its movement was filmed beside iOS's own on Apple's simulator, iOS 26.5.)
- [x] By day it is day, also after the app was left and is seen again. (`tests/e2e/pwa.spec.ts` "a phone that is dark for a moment", "a page that is seen again". Seen on Apple's simulator, iOS 26.5.)
- [x] The page stands still when iOS moves its view for the keyboard. (`tests/e2e/pwa.spec.ts` "the page is where the phone looks". Seen there too.)
- [x] What is written stays above the keyboard with no jump. (`tests/e2e/write.spec.ts`. Playwright has no keyboard to raise: it is played by the window growing shorter. On a real iPhone it is not tested.)
