# 11 — Search and explore

A lifetime archive is only worth keeping if you can wander back into it. Search finds what you are looking for; the explore doorways find what you forgot to look for. Everything here runs on the device, offline, from the local store.

## Search

- **Local full-text index** built in the query worker: a compact inverted index (e.g. MiniSearch or a purpose-built one) over body, tags and place names, with prefix matching, light typo tolerance (edit distance 1 for terms ≥ 5 letters), diacritic folding and a stemmer-free tokenizer shared with SQL (spec 04). The index is persisted in chunks to IndexedDB and updated incrementally on every local write and pull; it is never rebuilt from scratch on launch.
- **Query language**, typed or built by tapping filter tags: words, `"exact phrase"`, `#tag`, `-exclude`, `in:2027`, `in:march`, `before:2030-05`, `after:…`, `at:"Brooklyn"`, `hour:3`, `has:sketch`, `has:place`, `is:reply`, `is:pinned`, `weather:rain`, `night` (written after dark). Every filter also has a drawn control.
- **Results** in reading order (newest first by default; "best match" and "oldest first" available), grouped by year with counts in the margin, each match **highlighted with a highlighter-marker swipe** (baked mask, not a live filter). A tiny pencilled histogram above the results shows when the matches happened across the years; tapping a bar filters to that year.
- Latency: results update as you type, ≤ 50 ms for the 200,000-thought archive on an iPhone 13-class device (spec 17).

## Explore doorways (`/explore`)

Drawn as a page of tabs or a little cabinet of drawers in the approved direction.

| Doorway           | What it shows                                                                                                                                                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **On this day**   | Thoughts from today's date in every earlier year, as a stack of pages to leaf through. Also offered as a folded note at the top of the feed when such thoughts exist (dismissible, never nags)                                                                                 |
| **Riffle**        | Flick the pages and land on a random thought (weighted toward older, less-revisited thoughts). Shake to riffle on the phone if motion permission is granted. "Riffle again" and "Show me that day"                                                                             |
| **Places**        | A hand-drawn map (spec 03 map sketching) with pins sized by count; zoom from the world to a street-level cluster; tap a pin for that place's thoughts in time order. Pins never request tiles from anywhere: the map is the baked pencil coastlines plus the places themselves |
| **The clock**     | A 24-hour clock face drawn on paper with every thought as a dot at its local hour, night hours shaded; tap an hour wedge to read what you think about at 3 am. Also the week: a seven-column version by weekday                                                                |
| **The index**     | The back-of-the-book index: every `#tag` and every place, alphabetical, with page references (dates) like a real index; tap a reference to jump                                                                                                                                |
| **Word lens**     | Type any word: when it first appeared, when it last appeared, a pencil sparkline of its frequency per month across the life, and its peak period with a sample of thoughts. "When did I start thinking about X"                                                                |
| **Sketchbook**    | Only the drawings, as a contact sheet of thumbnails by year; tap to open, replay                                                                                                                                                                                               |
| **Threads**       | Chains of replies to past self (spec 13), each drawn as a string connecting scraps across years                                                                                                                                                                                |
| **Constellation** | Thoughts as dots arranged by meaning (spec 14, when meaning is on)                                                                                                                                                                                                             |
| **Echoes**        | For any thought: others with the same words, place, hour, or (with meaning on) the same idea, across the years                                                                                                                                                                 |

## Acceptance criteria

- [ ] Every query operator works and combines (unit tests over the seed, compared with a brute-force reference implementation on random queries: property test).
- [ ] Incremental index: after N local writes and pulls, the index equals one built from scratch (property test); no rebuild on launch (e2e timing).
- [ ] Search latency within budget on the 200,000 seed (performance test).
- [ ] Highlights mark the right spans, including phrases and folded diacritics (unit + visual baseline).
- [ ] On this day, riffle (deterministic with a seeded random in tests), places map (no network requests beyond the app), clock, index, word lens, sketchbook and threads each render and navigate correctly on the seed (one e2e per doorway + visual baselines).
- [ ] Everything here works with the network off (e2e suite run offline).
