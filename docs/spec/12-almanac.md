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

## Acceptance criteria

- [ ] Every statistic matches a brute-force SQL computation over the same seed (parity test: TS in the worker vs SQL), including time zone handling of "earliest/latest in the day" and year boundaries in the thought's own zone.
- [ ] Incremental recomputation: after writes, cached year results equal a fresh computation (property test).
- [ ] The almanac of the 200,000 seed opens within the screen budget (spec 17) and computing a year never blocks the main thread.
- [ ] Every chart renders as drawn art and has an accessible table equivalent for screen readers (e2e + axe).
- [ ] Visual baselines for the life page and a year book, both themes, phone and desktop.
