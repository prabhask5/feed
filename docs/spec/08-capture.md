# 08 — Capture

Getting a thought down is the reason the app exists. It must be faster than opening Notes.

## Time to cursor

From tapping the Home Screen icon (app not in memory, unlocked) to a focused text field with the keyboard up: **≤ 400 ms** on an iPhone 13-class device; from the app already in memory: **≤ 100 ms**. The composer is part of the shell's first paint, the field is focused programmatically on launch where iOS allows it (and a single tap anywhere on the blank scrap focuses it where it does not), and nothing else (sync, art, statistics) runs before it is interactive.

## The composer

- A blank scrap at the top of today's page; the hint line in pencil ("what's on your mind" or a prompt, spec 13).
- Plain text, multi-line, auto-growing. Line breaks kept. No formatting toolbar; `*emphasis*` and `#tags` are recognized and drawn (emphasis as a pencil underline, tags in red pencil), nothing else is markup.
- A pencil toggle switches the scrap to sketch mode (spec 09); a thought can have both text and a sketch.
- **Stamp** button (and ⌘/Ctrl+Enter): saves. The stamp animation runs (spec 03), the thought joins today's page, the composer clears and keeps focus for the next thought.
- **Draft** is saved to IndexedDB on every change (debounced 300 ms), so a half-written thought survives the app being killed; it is restored into the composer on the next launch.
- A small "place" chip on the scrap shows the place that will be stamped (spec 10), tappable to change or remove it for this thought; a "time" chip allows backdating (date and time picker drawn as a desk calendar and clock).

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

## Acceptance criteria

- [ ] Time to cursor budgets met (cold and warm launch, performance tests on WebKit iPhone profile; real-device numbers recorded by hand in CLAUDE.md §5).
- [ ] Stamp saves text, time zone, place and time; the composer is ready for the next thought within 100 ms (e2e with timing).
- [ ] Draft survives a killed context and is restored (e2e).
- [ ] Backdating moves the thought to the right page (e2e).
- [ ] Edit creates a revision and shows the mark; revision diff renders (e2e).
- [ ] Delete, Undo, trash restore, delete forever, 30-day purge (e2e + db test of the purge job).
- [ ] Emphasis and tags render; nothing else is interpreted as markup, including HTML (e2e with an XSS fixture).
