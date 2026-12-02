# 07 — The feed

The home screen: the whole life of thoughts as one endless sketchbook, newest at the top.

## Layout

- **The composer** sits at the top of today's page: a blank scrap with a pencil cursor (spec 08). Scrolling down leaves it behind; a pencil in the tool tray brings it back from anywhere.
- **Pages.** Thoughts are grouped by `local_date`. Each page begins with a hand-lettered date header ("Tuesday, the 1st of December") with that night's moon drawn beside it (spec 10) and, when thoughts carry places, a small postmark of the day's main place.
- **Thoughts** are written straight onto the page (spec 03): each begins with a charcoal mark, and the margin doodle beside it is chosen by hashing the thought's id, so the page feels drawn by hand but each thought always looks the same. The stamp (time, and place when known) is printed beneath the text. Sketch-only thoughts show the drawing larger. Replies to past thoughts show a small thread line and the quoted first words of the earlier thought (spec 13).
- **Months** are marked with a thin hand-drawn rule and the month's name in the margin.
- **Years** open with a **title page**: the year drawn large in hand lettering, the number of thoughts, the first and last thought of the year as bookends, a few of the year's places as stamps, and a doodle. With the feed newest-first, the title page is reached at the end of the year's pages (the scrolling direction is "back in time"); it reads as the year's cover as you go back.
- **Pinned thoughts** are clipped to the inside cover, a strip above today that holds at most a few; tapping one jumps to it.
- **Empty days are skipped**, but a gap of more than a week is marked with a small pencilled "…" and the span ("eleven quiet days").

## Scrolling

- **Virtualized** list with variable heights, measured once per thought and cached (height is a pure function of text, width, font metrics and sketch aspect ratio, so it can be computed off the main thread for thoughts not yet rendered; the cache is persisted per width bucket so reopening is instant).
- Smooth momentum scrolling with no blank frames at 120 Hz on a ProMotion iPhone; overscan generous enough that a fling never shows empty paper.
- Scroll position is restored exactly when returning from a thought, search or explore, and across app launches if the app was left within the last hour.
- **Jump to today**: the ribbon bookmark, which hangs at the top of the window wherever the feed is scrolled; tapping the status bar area (iOS) also scrolls to top.

### How the list is built

- The feed is a flat list of **rows**, newest first: a heading for each day that has thoughts, a row for each thought, and between days the rule of a month, the title page of a year, or the mark of a quiet gap. Rows are held as parallel typed arrays (kind, value, count, height), so 200,000 thoughts are about two megabytes and cross from the worker without being copied.
- A **worker** (`apps/web/workers/feed.worker.ts`) builds the rows from the day counts alone and answers at once with rough heights, then sends true heights newest first, 1,500 rows at a time (500 for the journal, whose days are read from the device: the device answers one reader at a time, and the page's own reads must get in between). A thought's height comes from its text, the page's width and the reading face's character widths (`apps/web/lib/feed/metrics.json`, written by `pnpm metrics`); it is within a line of what the browser lays out, and exact for most thoughts.
- Only the rows within one and a half windows of the screen are in the page, inside a spacer. What the browser measures of a drawn row replaces the worker's figure. Whenever a height above the window changes, the row at the top of the window is put back where it was by scrolling by however far it moved, in the same frame, so nothing on screen moves.
- Every row is a whole number of pixels tall and holds its children's margins inside itself. A margin that leaks out of a row makes it take more room than it measures, and the feed jumps by that much when the row leaves the page.
- **A feed taller than a browser can lay out.** Chromium and WebKit lay out nothing taller than about 33.5 million pixels and Firefox about 17.8 million; forty years of thoughts are taller. The spacer is never more than 6 million pixels: it is a window on the feed that is moved along it when the scroll comes within 500,000 pixels of its end, with the scroll position moved by as much the other way.
- After a jump, the rows in the window are drawn first and the rows around it a frame later; the row jumped to is put exactly at the top of the window once it is drawn. What is about to scroll into view has its mark, stamp, doodle and sketch drawn while the page is idle.
- The worker starts after the page's `load` event: the cursor comes first.
- **Two sources, one feed.** The worker's thoughts are the demo's invented archive or the device's own store (`packages/local`), behind one interface; everything above is the same for both. On the journal's page the composer is in the first paint and the feed is its own chunk of code, fetched while the cursor is already there.
- **The journal changes while it is open** (a thought is stamped, sync brings others). The worker then builds the rows again: for a few changed thoughts it recounts only their days and measures only the thoughts that are new or different; for many (a page of a first sync) it counts everything again, at most a few times a second. The page puts the new rows in place of the old without moving what is on screen: it notes where the row at the top of the window is, and once the new rows are drawn it measures the rows that stayed and scrolls by however far that row moved.
- **A change that would move what is being read waits.** When the rows in the window would not be the same rows, or the same thoughts, or (with the top of the feed in the window) something has come in above, the new rows are held and a pencil note says "2 changes from another device: show". What the owner stamps is put on its page at once, by the page itself, and the worker's rows then say the same.
- **A page is read by the piece.** The page asks the store for the thoughts at the places in a day that are near the window (`Store.slice`), a few rows each and further ahead of the way the feed is moving than behind it, so a day with thousands of thoughts costs what a day with three does. A thought not read yet keeps its room at the height worked out for it. A day whose thoughts changed stays drawn as it was until it has been read again.
- **Where the feed was.** A moment after the feed stops moving, the thought at the top of the window and its distance from the top are noted in `localStorage`. An app opened again within the hour jumps to that thought's day and, once the thought is drawn, puts it where it was; after an hour, or when the thought is gone, it opens at today. Visiting a thought does not move the feed at all: the thought is a sheet over it.
- Heights are kept in memory for the session. Keeping them between launches waits for the on-device store.

## The scrubber (time ruler)

A thin ruler on the right edge, drawn as a pencil scale with year ticks (and month ticks when zoomed), shown while scrolling and on touch. Dragging it moves through time; a floating hand-lettered label shows the month and year under the thumb, and the feed jumps to that point on release (live preview during the drag, using cached heights to compute positions without rendering). Tick density reflects how much was written (busier years have longer tick marks). Holding still on a year tick for half a second opens that year's title page, as do Page Up and Page Down on the ruler, which is a slider for the keyboard and for screen readers (arrows move by a hundredth, Home and End go to the ends). Its marks are placed by `transform`, and it appears and goes without a fade.

## Jump to a date

From the calendar that hangs beside the ribbon: a calendar drawn as a small desk calendar; days with thoughts have a graphite dot weighted by count. Choosing a day jumps there (or to the nearest day with thoughts).

## Acceptance criteria

- [x] Days, months, year title pages, quiet-gap markers and pinned strip render as described for the seed archive (e2e + visual baselines). (`tests/e2e/feed.spec.ts`; `tests/visual/screens.spec.ts`; on the demo archive)
- [x] Grouping uses each thought's own time zone (e2e with a seed spanning zones and DST). (`tests/e2e/feed.spec.ts` "days carry their heading"; `tests/unit/seed.test.ts`)
- [x] Each thought's mark and doodle are stable across reloads and devices (unit: hash → variant; e2e: two contexts compare). (`tests/unit/paper.test.ts`; `tests/e2e/feed.spec.ts` "a thought looks the same on every visit")
- [x] Scrolling the 200,000-thought seed: frame time within budget, no blank frames during a fling, no long task over 50 ms (performance trace, spec 17). (`tests/perf/feed.spec.ts`)
- [x] Scrubber drag to any year lands on the right day within one frame of release (e2e). (`tests/e2e/feed.spec.ts` "the time ruler moves through the years")
- [x] Scroll position restored after visiting a thought and after relaunch within an hour (e2e). (`tests/e2e/thought.spec.ts` "a thought opens on its own" and "opened again within the hour")
- [x] Jump to date, including a day with no thoughts (nearest is chosen) (e2e). (`tests/e2e/feed.spec.ts` "jump to a date")
