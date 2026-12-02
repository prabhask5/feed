# 01 — Product

## Who it is for

One person who wants to keep what they think about, in passing, for the rest of their life, and wants a place that is a pleasure to write into and to wander back through. It is a private object, like a pocket sketchbook carried for decades, not a productivity tool and not a social feed. There are no streak guilt mechanics, no scores, no reminders that nag.

## The experience in one paragraph

You tap the icon on your phone, and before your thumb leaves the glass there is a blank scrap of paper and a blinking pencil cursor. You write a line, or switch to the pencil and doodle, and tap the stamp: a rubber stamp presses the date, time and place onto the scrap with a small thump, and it is pinned to today's page. Scroll down and you are walking backwards through your own life, day by day, page by page, each year opening with a hand-lettered title page and closing with its last thought. You can riffle the pages to a random moment, ask what you were thinking on this day in other years, look up every time you wrote about "moving", see where on a hand-drawn map your thoughts came from, or read the almanac of a year. All of it works on a plane.

## Screens

| Screen   | Route                              | What it is                                                                                  | Spec          |
| -------- | ---------------------------------- | ------------------------------------------------------------------------------------------- | ------------- |
| Feed     | `/`                                | The endless sketchbook, newest first, with the composer on top                              | 07, 08        |
| Compose  | sheet over Feed (`/new` deep link) | Write and/or sketch, then stamp                                                             | 08, 09        |
| Thought  | `/t/:id`                           | One thought, its revisions, replies to it, related thoughts, replay of its sketch           | 08, 13, 14    |
| Search   | `/search`                          | The finder: full text, filters, and the explore doorways                                    | 11            |
| Explore  | `/explore/*`                       | On this day, riffle, places map, the clock, the index, word lens, sketchbook, constellation | 11, 14        |
| Almanac  | `/almanac`, `/almanac/:year`       | Statistics across the life and the year book of each year                                   | 12            |
| Settings | `/settings`                        | Passcode, lock, place and weather, sparks, meaning, import and export, devices, theme       | 05, 10, 13–15 |
| Lock     | `/lock`                            | Passcode entry                                                                              | 05            |
| Setup    | `/setup`                           | First-run wizard                                                                            | 05, 18        |
| Demo     | `/demo`                            | The real interface on an invented archive, in memory                                        | 18            |

Navigation is a desk metaphor rather than a tab bar: on the phone, a slim tool tray at the bottom (pencil = compose, magnifier = search, compass = explore, almanac = book, gear = settings) drawn as hand-drawn objects; on a wide screen, the sketchbook lies open on a desk, with the same tools beside it. The design milestone decides the exact form (spec 03).

As built, three of these are not addresses of their own. **Settings** is a sheet over the journal (the gear's place is taken by "settings" beside the composer), as is the trash. **The lock** is a cover drawn over whatever page is open, not `/lock`. **Explore**'s doorways are `/explore?door=<name>` and a year's book is `/almanac?year=<year>`, so that each is one static page kept for when there is no network; a year to print is `/almanac/<year>/print`. On the journal's own pages the way from one screen to another is a line of written links (search, explore, almanac, settings, trash) and "back to the journal"; the drawn tool tray is on the demo and the design pages, and putting it on the journal is part of the polish pass with the owner.

## Words

- A **thought**: one entry; text, a sketch, or both.
- A **page**: one day of thoughts, in the time zone the day's thoughts were written in.
- A **stamp**: the date, time and place printed on a thought.
- A **year book**: the almanac of one year.

Copy voice: warm, quiet, first-person-friendly, sentence case, no exclamation marks, no productivity language ("streak", "goal", "crush"). Empty states get one line in pencil.

## Acceptance criteria

- [x] Every screen in the table exists, is reachable from the navigation, and has an end-to-end test of its main path (named in the section that owns it). (feed, compose and `/new`: `tests/e2e/journal.spec.ts`, `composer.spec.ts`, `sparks.spec.ts`; thought: `thought.spec.ts`; search: `search.spec.ts`; explore: `explore.spec.ts`, `meaning.spec.ts`; almanac: `almanac.spec.ts`, `print.spec.ts`; settings: `settings.spec.ts`, `place.spec.ts`, `archive.spec.ts`, `nudge.spec.ts`, `shortcut.spec.ts`; lock: `lock.spec.ts`; setup: `setup.spec.ts`; demo: `feed.spec.ts`, `demo-only.spec.ts`. The ways between them: `tests/offline/journal.spec.ts` opens each from the journal)
- [x] The copy rules are checked by a lint over the message catalogue (no `!`, no banned words). (`tests/unit/copy.test.ts`. There is no message catalogue: the lint reads every component and page and checks every piece of text that can be shown, the prompt deck and the nudge)
