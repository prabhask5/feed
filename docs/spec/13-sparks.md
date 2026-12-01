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

## Acceptance criteria

- [ ] Prompt deck: draw, add, retire; a thought keeps its prompt (e2e).
- [ ] Reply creates the link; thread renders across years (e2e + visual baseline).
- [ ] Nudge job sends at most one push a day within the window, never with thought text, and nothing when off (unit with fake clock and fake push service).
- [ ] `POST /api/v1/thoughts` with an API token creates a thought that syncs to the app (e2e).
- [ ] `/new?text=` opens the composer prefilled (e2e).
