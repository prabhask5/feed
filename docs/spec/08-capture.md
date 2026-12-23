# 08 — Capture

Getting a thought down is the reason the app exists. It must be faster than opening Notes.

## Time to cursor

From tapping the Home Screen icon (app not in memory, unlocked) to a focused text field with the keyboard up: **≤ 400 ms** on an iPhone 13-class device; from the app already in memory: **≤ 100 ms**. The composer is part of the shell's first paint, the field is focused programmatically on launch where iOS allows it (and a single tap anywhere on the blank scrap focuses it where it does not), and nothing else (sync, art, statistics) runs before it is interactive.

## The composer

- A blank scrap at the top of today's page; the hint line in pencil ("what's on your mind" or a prompt, spec 13).
- Plain text, multi-line, auto-growing. Line breaks kept. No formatting toolbar; `*emphasis*` and `#tags` are recognized and drawn (emphasis as a pencil underline, tags in red pencil), nothing else is markup. Emphasis is one line's words between two stars with no space just inside them (`2 * 3 * 4` is arithmetic); a tag is what the whole journal calls a tag (spec 04: the `#` of a link is not one). Everything else, HTML included, is shown as the characters it is.
- A pencil toggle switches the scrap to sketch mode (spec 09); a thought can have both text and a sketch.
- **Stamp** button (and ⌘/Ctrl+Enter): saves. The stamp animation runs (spec 03), the thought joins today's page, the composer clears and keeps focus for the next thought.
- **Draft** is saved to IndexedDB on every change (debounced 300 ms), so a half-written thought survives the app being killed; it is restored into the composer on the next launch. It is kept at once, without waiting for the pause, when the app is put away. The draft is the device's own and is sent nowhere. Stamping takes it away in the same transaction that saves the thought, so a thought is never both. **The room it needs**: the composer grows with its text, and a composer that grew after the page was painted would push the feed down, so the height the draft took is kept in `localStorage` and given to the composer by a script before the first paint; the text arrives into room that is already there. If the owner starts writing before the draft is back, what they write stays.
- A small "place" chip on the scrap shows the place that will be stamped (spec 10), tappable to change or remove it for this thought; a "time" chip allows backdating (date and time picker drawn as a desk calendar and clock). Built so far: the time chip, which says "now" and opens a sheet with a day and a time (the browser's own fields, until the desk calendar and clock are drawn); a moment that has not come is refused; the chip then says the moment ("15 Jan 2026, 08:30") and goes back to "now" after the stamp. The place chip comes with places (spec 10).

## What gets stamped

| Field                      | Value                                                         |
| -------------------------- | ------------------------------------------------------------- |
| `written_at`               | Device clock at the tap of the stamp (or the backdated value) |
| `tz`                       | The device's current IANA zone                                |
| `lat`, `lng`, `accuracy_m` | Latest position if place is on and a fix is fresh (spec 10)   |
| `place_id`                 | Resolved on device (spec 10)                                  |
| `source`                   | `app`                                                         |

## Reading and editing a thought

- Tapping a thought opens `/t/:id`: the scrap at full size, its stamp, the sketch (with a replay button), revisions ("written … · edited twice"), replies and the thought it replies to, related thoughts (spec 14 when on), and actions: edit, reply, pin, copy, delete.
- **Edit** opens the composer with the thought; saving writes a new revision (spec 04). The stamp does not change unless the owner changes the time or place explicitly. Edited thoughts carry a small pencilled "ed." in the corner.
- **Revisions** are listed as layered sheets of tracing paper; tapping shows a diff (words struck through in pencil, additions in ink).
- **Delete** moves it to the trash with an Undo sticky note for 6 s. The trash (Settings) lists deleted thoughts with restore and delete-forever; it empties itself after 30 days.
- Swipe actions in the feed: swipe left for delete, swipe right for reply. Long-press for the action menu.

### As built

- **A thought opens as a sheet over the feed**, and its address is `/t/:id` while it is open (the browser's Back closes it). The feed underneath is not touched, so it is where it was when the sheet closes. Opened by its address in a new window, it is the journal's page with that thought open on it; the service worker answers any `/t/:id` with the journal's page, so it opens with no network too. A tap and a long press both open the sheet, which is where the actions are.
- **Edit** is in the sheet: the words, and the moment through the same chip as the composer's. Saving with nothing changed is not an edit. The feed marks an edited thought with a pencilled "ed." on the journal's page (the demo's drawing is as approved, without it).
- **Revisions** are on the server. The device fetches a thought's earlier versions when they are looked at and keeps them (a version never changes); with no network it shows what it has kept and says there may be more. Each version is shown against the one that replaced it, word by word (`packages/shared/src/diff.ts`).
- **Throwing away**: from the sheet, or by dragging the thought to the left with a finger (96 px or more; the drag moves it by `transform` only). A note offers to take it back for six seconds. Swipe right for a reply comes with replies (spec 13).
- **The trash** is opened from the journal's page until Settings exists. Deleting for good takes saying so twice, and is an operation like any other (`thought.purge`): the thought and its revisions leave the server, and a tombstone takes it off every other device.
- **The purge** is a function in Postgres (`fd_purge`), called by the server once an hour: thoughts thirty days in the trash are deleted for good, and applied operations older than that are forgotten.
- **What the owner does is shown at once.** A change made on this page (throwing away, taking back, editing) is the owner's own, and the feed adopts the rows that follow without asking; a change from elsewhere that would move the page still waits (spec 07).

## Acceptance criteria

- [x] Time to cursor budgets met (cold and warm launch, performance tests on WebKit iPhone profile; real-device numbers recorded by hand in ARCHITECTURE.md § Outside programs). (`tests/perf/journal.spec.ts` on the journal's page with the lock, a draft and thoughts on the device, and `tests/perf/feed.spec.ts` on the demo: Chromium with the iPhone's screen and the processor slowed four times, the only engine that can slow it. The real-device numbers are the owner's to take)
- [x] Stamp saves text, time zone, place and time; the composer is ready for the next thought within 100 ms (e2e with timing). (`tests/e2e/composer.spec.ts` "a stamp saves the words"; the place comes with spec 10)
- [x] Draft survives a killed context and is restored (e2e). (`tests/e2e/composer.spec.ts` "a thought begun and not stamped"; `tests/unit/local.test.ts`)
- [x] Backdating moves the thought to the right page (e2e). (`tests/e2e/composer.spec.ts` "a thought can be given the moment it was written")
- [x] Edit creates a revision and shows the mark; revision diff renders (e2e). (`tests/e2e/thought.spec.ts` "an edit keeps the version it replaces"; `tests/unit/diff.test.ts`)
- [x] Delete, Undo, trash restore, delete forever, 30-day purge (e2e + db test of the purge job). (`tests/e2e/thought.spec.ts` "a thought thrown away" and "a thought swiped to the left"; `tests/db/sync.test.ts` "the trash"; `tests/unit/local.test.ts`)
- [x] Emphasis and tags render; nothing else is interpreted as markup, including HTML (e2e with an XSS fixture). (`tests/e2e/composer.spec.ts` "emphasis and tags are drawn"; `tests/unit/parity.test.ts` "where the tags are")
