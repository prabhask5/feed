# 11 — Search and explore

A lifetime archive is only worth keeping if you can wander back into it. Search finds what you are looking for; the explore doorways find what you forgot to look for. Everything here runs on the device, offline, from the local store.

## Search

- **Local full-text index** built in the query worker: a compact inverted index (e.g. MiniSearch or a purpose-built one) over body, tags and place names, with prefix matching, light typo tolerance (edit distance 1 for terms ≥ 5 letters), diacritic folding and a stemmer-free tokenizer shared with SQL (spec 04). The index is persisted in chunks to IndexedDB and updated incrementally on every local write and pull; it is never rebuilt from scratch on launch.
- **Query language**, typed or built by tapping filter tags: words, `"exact phrase"`, `#tag`, `-exclude`, `in:2027`, `in:march`, `before:2030-05`, `after:…`, `at:"Brooklyn"`, `hour:3`, `has:sketch`, `has:place`, `is:reply`, `is:pinned`, `weather:rain`, `night` (written after dark). Every filter also has a drawn control.
- **Results** in reading order (newest first by default; "best match" and "oldest first" available), grouped by year with counts in the margin, each match **highlighted with a highlighter-marker swipe** (baked mask, not a live filter). A tiny pencilled histogram above the results shows when the matches happened across the years; tapping a bar filters to that year.
- Latency: results update as you type, ≤ 50 ms for the 200,000-thought archive on an iPhone 13-class device (spec 17).

### As built: the core of search

Everything here is in `packages/shared/src/search/`, pure, and the same on the server and the device.

- **Words** (`fold.ts`, and `fd_tokens` in SQL, migration 0006; one set of fixtures holds the two together). A text is lower-cased, its accents are taken off (`ß` is `ss`, `æ` is `ae`, `ø` is `o`, and so on), and it is split wherever there is something that is neither a letter nor a digit: white space, punctuation, the signs of Latin-1, the general and CJK punctuation blocks. The underscore is a letter. A word is cut at 64 characters. So "don't" is two words, `don` and `t`, and a run of Chinese or Japanese without punctuation is one word, found by its beginning.
- **The query language** (`query.ts`). Everything typed is a query and nothing is an error: a piece that is not a filter is read as words.
  - A word is found at the **beginning** of a word of the thought or of its place's name; a word of **five letters or more** is also found one letter away (one added, dropped or changed). Words are not stemmed.
  - `"a phrase"` is those words side by side in what was written, exactly. A quotation left open is a phrase as far as it goes. A typed word that is several words (`don't`, `9:41`) is a phrase.
  - `#tag` is a tag of the thought, exactly. `-` before anything excludes it.
  - `in:2027`, `in:march` (a month's name or its first three letters or more, of any year), `before:` and `after:` a year, a month or a day (`before:2030-05` is before the 1st of May; `after:2029` is after the 31st of December), `at:brook` or `at:"new york"` (words of the place's name side by side, the last by its beginning), `hour:3` or `hour:22-4` (round midnight), `has:sketch`, `has:place`, `is:reply`, `is:pinned`, `is:night` (written after dark), `weather:rain`.
  - **The bare word `night` is a word.** Written after dark is `is:night`: a journal says "night" too often for the word to be taken away from it.
- **What answers a query** is defined the plain way, one thought at a time (`match.ts`), and that is also what marks the words to highlight: each word that answered, each phrase whole, a tag with its `#`, overlapping answers once, nothing for what was excluded.
- **The index** (`index.ts`) answers the same question quickly. Thoughts are numbered as they are added; a thought that changes is added again and its old entry struck out, so nothing written down moves. For each entry it keeps its words as numbers, its tags, its place's name and the facts the filters ask about; for each word, the entries that have it. A query is one pass over the entries, newest first, which gives the count, the count for each year and the first page at once. "Best first" puts the thoughts that say the most of what was asked, the most exactly, first. It is written down in chunks of 2,000 entries, only those that changed, with the words new to its vocabulary, and read back without reading a thought again.
- **Measured** on the 200,000-thought archive, on an Apple-silicon laptop: a query takes 2 to 14 ms (the slowest is a single letter that most thoughts answer), the first query after a change 66 ms (the order of the thoughts is made again), reading the index back 0.8 s, building it from nothing 4 s, and it holds about 40 MB.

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

- [x] Every query operator works and combines (unit tests over the seed, compared with a brute-force reference implementation on random queries: property test). (`tests/unit/search.test.ts` "the query language", "what answers a query", and "the index › answers every query as asking each thought does": 400 random queries of every kind over the small archive)
- [ ] Incremental index: after N local writes and pulls, the index equals one built from scratch (property test); no rebuild on launch (e2e timing).
- [ ] Search latency within budget on the 200,000 seed (performance test).
- [ ] Highlights mark the right spans, including phrases and folded diacritics (unit + visual baseline).
- [ ] On this day, riffle (deterministic with a seeded random in tests), places map (no network requests beyond the app), clock, index, word lens, sketchbook and threads each render and navigate correctly on the seed (one e2e per doorway + visual baselines).
- [ ] Everything here works with the network off (e2e suite run offline).
