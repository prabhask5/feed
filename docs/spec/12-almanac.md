# 12 — Almanac

Statistics that read like a beautifully kept ledger, not a dashboard. Every chart is drawn with the toolkit (spec 03): hatched pencil bars, inked lines, graphite heatmaps. Everything is computed on the device in the query worker, cached per year, and recomputed incrementally when a year's thoughts change.

## The life (`/almanac`)

- **Thoughts per year**: a hatched bar per year, the current year's bar still being drawn (its partial pencil). Tap a bar for that year book.
- **Firsts and lasts**: the very first thought ever and the most recent, side by side as bookends; the earliest-in-the-day thought ever written (closest after 4 am, "the earliest you were up thinking") and the latest-at-night (closest before 4 am), with their stamps.
- **Totals**: thoughts, words, sketches, places, days with at least one thought, years kept; average thoughts per active day; longest quiet gap and the busiest day ever (as facts, never as streaks to keep).
- **A life calendar**: every week of the years kept as a small square, shaded by how much was written; tap a week to jump there.
- **Rhythms**: the clock and weekday views in summary (full versions in explore), and month-of-year (do you think more in winter).
- **Places**: count of places, the most-visited, the farthest from home (home = the place with most thoughts), a mini pencil map.
- **Words**: most-used words (stop words removed per language), tags by year, the longest thought.

## A year book (`/almanac/:year`)

Laid out like a page spread in a yearbook or a field guide:

- The year in hand lettering, the count, words, sketches, places.
- **First and last thought of the year**, as opening and closing quotations.
- Earliest and latest thought of the day within the year.
- **Month by month**: a row of small graphite heatmap calendars (GitHub-like, but drawn), each day's shade by count.
- **The busiest day** with its thoughts.
- **The year's places** on a small map, and a list of new places first visited that year.
- **The year's words**: the words that defined the year (most over-represented compared to the owner's other years, by a simple log-odds ratio), lettered at sizes by weight, not a generic word cloud.
- **Sketches of the year** as a contact sheet.
- **Then and now**: one thought from exactly one, five and ten years earlier (when they exist).
- Navigation to the previous and next year as page turns.

## As built

- **The arithmetic** (`packages/shared/src/almanac.ts`) is pure. A year is worked out from its own thoughts (`yearStats`); a life is added up from its years (`lifeStats`), so a change to a thought costs its year and nothing else. A thought's day, hour and year are those of the time zone it was written in.
- **The day turns at four in the morning.** "The earliest you were up thinking" is the thought written soonest after 04:00 on its own clock; "the latest at night" the one written latest before it. Of two at the same minute, the one written first.
- **Words** are the search's words (spec 11). The count of words is all of them; the words that are _counted as words_ (most written, a year's own) are three letters or more, not a number, and not one of about a hundred common English words. Other languages have no such list yet.
- **A year's own words** are those likelier in that year than in the owner's other years: the log of the odds ratio, with one added to every count, for words written at least three times in the year.
- **Home** is the place with the most thoughts; the farthest place is measured from it. A place is where its earliest thought with coordinates says. **A place is new** in the year of its first thought.
- **The longest quiet** is the longest run of days with nothing written between two days that have something. **A week** begins on Monday.
- **Kept on the device** (`packages/local/src/almanac.ts`): each year's figures are written down beside the thoughts. When the almanac is opened, the years that have changed are worked out again: those of thoughts written since (by their `changed` number), those that have a place that was renamed, and any year that does not hold as many thoughts as the device does (a thought moved to another year, deleted for good, or arrived in a first sync says nothing of the year it left or joined).
- **A worker** (`workers/almanac.worker.ts`) does the counting and answers with the life and with a year's book; while the almanac is open it counts again when the journal changes.
- **The screens**: `/almanac` (the life) and `/almanac?year=2025` (a year's book), from `almanac` beside the note on the journal's page. Every chart is drawn with the toolkit and has beside it a table, for screen readers, that says the same. A year's bar on the life opens its book; a week pressed on the life calendar opens the journal at that week; the pages of a book turn to the years before and after that have thoughts.
- **On the demo** the same screens are `/design/life` and `/design/yearbook`, which is where their visual baselines are taken.
- **This year's bar is still being drawn.** In "Year by year" the bar of the year it now is has its near side and part of its top, and its shading stops short of the top (`bars(..., { open })` in `packages/paper/src/charts.ts`). The year is the device's own.
- **The little words left out are those of the thought's language** (`packages/shared/src/stopwords.ts`): English, Spanish, French, German, Portuguese, Italian and Dutch, each as the tokenizer folds it. A thought is taken to be English unless another language's little words are at least three of its words and more of them than English's are, so a short thought, or one with a foreign word or two, stays English; one language's little words ("die", "war", "son", "come", "door") are never taken out of another's thoughts. Other languages count every word of three letters or more. The gatherings of the constellation name themselves the same way. Years already worked out on a device are worked out again (the almanac's format is 2).

## Acceptance criteria

- [x] Every statistic matches a brute-force SQL computation over the same seed (parity test: TS in the worker vs SQL), including time zone handling of "earliest/latest in the day" and year boundaries in the thought's own zone. (`tests/db/almanac.test.ts`: the small invented archive, in several time zones, counted by plain SQL: each year's figures and the life's)
- [x] Incremental recomputation: after writes, cached year results equal a fresh computation (property test). (`tests/unit/almanac.test.ts` "after any run of changes, counting only the years that changed…"; `tests/unit/almanac-keeper.test.ts`)
- [x] The almanac of the 200,000 seed opens within the screen budget (spec 17) and computing a year never blocks the main thread. (`tests/perf/almanac.spec.ts`: the slowest year worked out in 51 ms, the life added up and a book made in 37 ms, no long task; it times the counting, not the reading of thoughts from the device)
- [x] Every chart renders as drawn art and has an accessible table equivalent for screen readers (e2e + axe). (`tests/e2e/almanac.spec.ts`; axe runs on every e2e page)
- [x] Visual baselines for the life page and a year book, both themes, phone and desktop. (`tests/visual/screens.spec.ts` "life" and "yearbook", on the demo's ten years)
