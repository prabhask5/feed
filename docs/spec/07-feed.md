# 07 — The feed

The home screen: the whole life of thoughts as one endless sketchbook, newest at the top.

## Layout

- **The composer** sits at the top of today's page: a blank scrap with a pencil cursor (spec 08). Scrolling down leaves it behind; a pencil in the tool tray brings it back from anywhere.
- **Pages.** Thoughts are grouped by `local_date`. Each page begins with a hand-lettered date header ("Tuesday, the 1st of December") with that night's moon drawn beside it (spec 10) and, when thoughts carry places, a small postmark of the day's main place.
- **Thoughts** are scraps on the page: the attachment (tape, clip, pin, none), slight rotation (±1.5°), paper stock variant and margin doodle are chosen by hashing the thought's id within the approved direction, so the page feels collected but each thought always looks the same. The stamp (time, and place when known) is printed on the scrap's corner. Sketch-only thoughts show the drawing on a larger scrap. Replies to past thoughts show a small thread line and the quoted first words of the earlier thought (spec 13).
- **Months** are marked with a thin hand-drawn rule and the month's name in the margin.
- **Years** open with a **title page**: the year drawn large in hand lettering, the number of thoughts, the first and last thought of the year as bookends, a few of the year's places as stamps, and a doodle. With the feed newest-first, the title page is reached at the end of the year's pages (the scrolling direction is "back in time"); it reads as the year's cover as you go back.
- **Pinned thoughts** are clipped to the inside cover, a strip above today that holds at most a few; tapping one jumps to it.
- **Empty days are skipped**, but a gap of more than a week is marked with a small pencilled "…" and the span ("eleven quiet days").

## Scrolling

- **Virtualized** list with variable heights, measured once per thought and cached (height is a pure function of text, width, font metrics and sketch aspect ratio, so it can be computed off the main thread for thoughts not yet rendered; the cache is persisted per width bucket so reopening is instant).
- Smooth momentum scrolling with no blank frames at 120 Hz on a ProMotion iPhone; overscan generous enough that a fling never shows empty paper.
- Scroll position is restored exactly when returning from a thought, search or explore, and across app launches if the app was left within the last hour.
- **Jump to today**: the ribbon bookmark at the top; tapping the status bar area (iOS) also scrolls to top.

## The scrubber (time ruler)

A thin ruler on the right edge, drawn as a pencil scale with year ticks (and month ticks when zoomed), shown while scrolling and on touch. Dragging it moves through time; a floating hand-lettered label shows the month and year under the thumb, and the feed jumps to that point on release (live preview during the drag, using cached heights to compute positions without rendering). Tick density reflects how much was written (busier years have longer tick marks). Long-press on a year tick opens that year's title page.

## Jump to a date

From the scrubber's label or the search screen: a calendar drawn as a small desk calendar; days with thoughts have a graphite dot weighted by count. Choosing a day jumps there (or to the nearest day with thoughts).

## Acceptance criteria

- [ ] Days, months, year title pages, quiet-gap markers and pinned strip render as described for the seed archive (e2e + visual baselines).
- [ ] Grouping uses each thought's own time zone (e2e with a seed spanning zones and DST).
- [ ] Each thought's attachment, rotation and doodle are stable across reloads and devices (unit: hash → variant; e2e: two contexts compare).
- [ ] Scrolling the 200,000-thought seed: frame time within budget, no blank frames during a fling, no long task over 50 ms (performance trace, spec 17).
- [ ] Scrubber drag to any year lands on the right day within one frame of release (e2e).
- [ ] Scroll position restored after visiting a thought and after relaunch within an hour (e2e).
- [ ] Jump to date, including a day with no thoughts (nearest is chosen) (e2e).
