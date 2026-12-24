# 08 — Writing

Getting a thought down is the reason the app exists. It must be faster than opening Notes.

## From the icon to a cursor

The blank page is in the HTML the server sends (and the service worker keeps), with its field in it. The day of the week, its paper and its date are put on by a short script as the page is read, so the first frame is already right; the field has the cursor before any of the app has started, and what is typed before that is kept. Nothing else is on the way: the other sheets, sync, places and search are fetched once the page is at rest. The budgets are 400 ms on a first visit and 100 ms from the device (spec 17).

iOS gives a page the keyboard only for a press. The first tap anywhere on the sheet is therefore a tap on the words.

## The blank page

- Plain text on as many lines as are wanted. No toolbar and no markup; `#word` is a tag (spec 04) and is only text to look at.
- The words are set as the headline they will be: 42 px, and larger or smaller as they grow (spec 23).
- The line under them says what is noted by itself: the time, the place when that is on, and the moon. With no signal the double rule at the top is dotted, and the line says "No signal. Your thoughts are kept here."
- The key at the top right has today's count, and leads to today's paper. On a computer the paper lies beside the page, and there it only says how many.
- `⌘` or `Ctrl` with `Enter` prints. So does the key **Print it**. With nothing written it shakes its head.

## Printing

- The thought is on the device for good, in the same transaction that lets go of its draft, before anything is sent anywhere (spec 06): within 50 ms of the press.
- The page is blank again at once, with the cursor on it and the keyboard still up. The thought is inked and flies into the paper over it; the next one never waits for it.
- "Printed. Page one.", or with no signal "Printed, and kept here." Ink runs along the rule for each thought that has been sent.
- If the device has no room for it, the words are put back and the line says so.

What is kept with a thought, without asking: the moment, the time zone, and, when they are switched on, where it was written and the weather there.

## The draft

What is on the blank page is kept a quarter of a second after the last letter, and at once when the app goes out of sight. It is there again however the app was closed. It is the device's own and is never sent. When the app locks, a draft is taken off the page, and it is put back when it is opened.

## Acceptance criteria

- [x] The page can be written on before the app has started, and what is written then is printed. (`tests/e2e/write.spec.ts`)
- [x] A printed thought is on the device, on the paper and on the server; the page is blank and has the cursor. (`tests/e2e/write.spec.ts`; the times: `tests/perf/journal.spec.ts`)
- [x] `⌘Enter`, an empty page, several thoughts one after another, and a draft that outlives the page. (`tests/e2e/write.spec.ts`)
- [x] No signal: the dotted rule, the words, and one sending when it is back. (`tests/e2e/write.spec.ts`, `tests/e2e/sync.spec.ts`)
- [x] The draft is off the page while the app is locked. (`tests/e2e/lock.spec.ts` "words begun and not printed")
