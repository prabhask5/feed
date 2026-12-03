# 13 — Sparks

Gentle ways to help thoughts happen. All optional, none of them nags, and none of them counts anything against the owner.

## Prompt cards

- When the composer is empty, its hint line can show a prompt from a small deck (Settings: off, sometimes, always). Built-in deck of ~200 thoughtful prompts across kinds (noticing, remembering, wondering, wanting, small joys), written for this app; the owner can add their own and retire any.
- Tapping the hint "draws a card" (a little card flip) for another prompt. A thought written under a prompt keeps `prompt_id`, and the prompt is shown faintly on the scrap.

## Replies to past self

- From any thought, **Reply** opens the composer with the earlier thought quoted on a small torn slip above it. The new thought has `reply_to`.
- Threads are shown in the thought view as a string of scraps connected by a drawn thread across years, and in explore (spec 11).
- **Then and now**: "On this day" and the riffle offer "answer this" on the thought they show.

## Nudges

- Optional web push, off by default: **one nudge a day at a random time** within a window the owner chooses (e.g. 9 am to 9 pm), or on chosen days only. Text is generic and never contains thought text ("A blank page is waiting"). Tapping opens the composer directly with a prompt.
- Push requires the Home Screen app on iOS; it is requested only from a button in Settings. Web push uses VAPID keys generated at setup.

## Capture from outside the app

- **iOS Shortcut**: the README provides a Shortcut that asks for text (or dictation) and posts to `POST /api/v1/thoughts` with an API token, with the location if the Shortcut has it. "Hey Siri, feed thought" works without opening the app. The Shortcut's thoughts are marked `source: shortcut`.
- Pasting or sharing text into the composer by `/new?text=…` deep link.

## As built: answering, and words from outside

- **Reply** is a button on a thought's sheet. The sheet closes and the composer says what is being answered, in the room of its hint ("answering 14 MAR 2026 — Is the heron…"), with a `×` to call it off; the next stamp carries `reply_to`. Nothing on the page moves for it.
- **In the feed** a thought that answers an earlier one has a line above it with the earlier thought's day and first words (the feed already keeps room for that line). The earlier thought is looked up on the device when the answer is about to be drawn.
- **On a thought's sheet** its thread is a short string: what it answers above, what answers it below, each a way to that thought. Whole threads are in explore (spec 11).
- **Answer this** is under each thought of "On this day" and under the riffle's landing. It opens the journal with that thought being answered (`/?reply=<id>`; the address is put back to `/` at once).
- **`/new?text=…`** opens the journal with those words in the composer, not stamped. They come before a draft that was kept. The address is read on the device and then put back to `/`.
- **The torn slip.** What a thought answers is on a slip: a strip of the paper a shade darker, straight along its top and left and ragged down its right and along its foot, in the feed and in the composer. Its outline is made once by the toolkit (`tornEdge` in `packages/paper/src/slips.ts`) and given to the styles as `--torn`; it takes exactly the room the line always took.
- **The thread.** A thought's thread on its sheet, and each thread in explore, hangs from one pencilled line that wanders a little (`threadString`, given to the styles as a mask, `--thread`), in place of the dotted rule.

## As built: the prompt deck

- **The deck** is two hundred questions written for Feed, forty of each kind (noticing, remembering, wondering, wanting, small joys), in `packages/shared/src/prompts.ts`. Each can be answered in a line; none asks for a list or a count. Migration 0007 puts them in `fd_prompts` as built-in cards that belong to no one and that everyone may read; a card's id is made from its words. A device has the deck after its first sync.
- **How often** is a setting (`prompts`: `off`, `sometimes`, `always`; off until chosen), in Settings. `always`: there is a card whenever the composer is ready for a thought. `sometimes`: on one opening of the app in three.
- **The card** takes the place of the composer's hint, in the same room and on one line. A tap draws another (it turns as it comes, by transform alone, and not at all with reduced motion); a `×` beside it puts it away for this thought. It is fetched after the page has loaded, so it is never on the way to the cursor.
- **A thought stamped while a card is showing keeps it** (`prompt_id`), unless it is an answer to an earlier thought. In the feed the card's words are a faint line above the thought (the feed keeps a line's room for it).
- **The owner's own cards** are added in Settings (`prompt.create`). **Retiring** a card, the deck's or the owner's, is a list in the owner's settings (`retired_prompts`): a built-in card belongs to no one, so its retirement cannot be on the card. A retired card is not drawn again; it can be brought back. A card is never deleted, so a thought written under it keeps its words.

## As built: nudges

- **Off until asked for**, from `nudge me once a day` in Settings, on the device that is to be nudged. That button is the only place the notification permission is requested. On an iPhone it works from the Home Screen app only, and the button says so where the browser has no push.
- **A push carries nothing.** The server sends each subscribed device an empty push (no payload, so nothing to encrypt and nothing to read), and the service worker shows the words it holds itself: "A blank page is waiting." under one tag, so a second replaces the first. No word of a thought, or of anything else, passes through Apple's, Google's or Mozilla's push service.
- **Who is sending** is said with a VAPID key pair (RFC 8292), made the first time it is wanted and kept at `/data/vapid.json`, and a contact: `FEED_PUSH_CONTACT`, or the address nudges were switched on at. (The spec's "generated at setup" is "generated at first use": an instance set up before this has them too.)
- **When.** The window (`nudge_from`, `nudge_to`: hours on the clock, nine to nine at first), the days (`nudge_days`, 0 is Monday) and the clock's time zone (`nudge_tz`, that of the device nudges were switched on from) are settings (migration 0008) and sync like the rest. Each day's moment is random within the window and fixed by the date and the instance's secret, so a restart does not choose again. The server looks every minute; once the day's nudge has gone (`/data/nudge.json`) it does not ask the database again until the next day. A server that was away at the moment sends when it is back, if the window is still open, and nothing if it has closed.
- **A device that is gone** (the push service answers 404 or 410) is forgotten. Signing a device out forgets its subscription; switching nudges off unsubscribes the device it is done on, and the server sends to none.
- **A tap** opens `/new?card=1`: the composer, with a card from the deck whether or not cards are otherwise shown.
- **Not checked against a real push service.** The unit tests check the token as a push service would (ES256 over the claims of RFC 8292) and that nothing is sent in the body; the e2e test hands the service worker a push from inside the worker. Whether Apple's service accepts an empty push with this token, and what iOS shows, is for a real iPhone, and has not been written down.

## As built: the iOS Shortcut and API tokens

- [`docs/shortcut.md`](../shortcut.md) says how to make the Shortcut: a file cannot be shipped, because Apple signs each for the account that made it.
- Settings has "Other programs": make a token (shown once), see each token's first letters and when it was last used, revoke one.

## Acceptance criteria

- [x] Prompt deck: draw, add, retire; a thought keeps its prompt (e2e). (`tests/e2e/sparks.spec.ts` "prompt cards…"; `tests/unit/local.test.ts` "the prompt deck"; `tests/db/sync.test.ts` "the prompt deck")
- [x] Reply creates the link; thread renders across years. (`tests/e2e/sparks.spec.ts` "a thought is answered from its sheet…"; the baselines `journal-thread-*` and `journal-door-threads-*`)
- [x] Nudge job sends at most one push a day within the window, never with thought text, and nothing when off (unit with fake clock and fake push service). (`tests/unit/nudge.test.ts`; `tests/db/jobs.test.ts` "the nudge and the database"; `tests/e2e/nudge.spec.ts`)
- [x] `POST /api/v1/thoughts` with an API token creates a thought that syncs to the app (e2e). (`tests/e2e/shortcut.spec.ts`)
- [x] `/new?text=` opens the composer prefilled (e2e). (`tests/e2e/sparks.spec.ts` "/new?text= opens the composer…")
