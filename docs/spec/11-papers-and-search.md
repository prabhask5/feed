# 11 — Papers and search

Every paper so far, and finding a story in them. Both are answered on the device, from its own copy.

## The papers

- A small paper for each day that has a thought, in that day's colour, with the day, the first words of its lead, and a thicker pile the more there is in it. They lie under their months, the newest first.
- A lifetime is a list of months, each with its room kept from the start: only the months near the window have their papers in the page. The days are counted in a worker (`workers/back.worker.ts`), once, and after that only those that changed.
- Pressed, a paper unfolds. Closed, it folds up and goes back to its place, which is brought into sight.

## Finding a story

Typing in "Find a story" answers at each letter: how many stories, then the stories, the newest first, with what was looked for marked. Forty are shown at a time. Pressed, a story opens, and its way back leads to the search as it was. `/` puts the cursor there.

What can be typed (`packages/shared/src/search/query.ts`); nothing is an error, and a piece that is not a filter is read as words:

- A **word** is found at the beginning of a word of the thought or of its place's name. A word of five letters or more is also found one letter away. Capitals and accents do not matter.
- `"a phrase"` is those words side by side, in whichever quotation marks a keyboard writes. `#tag` is a tag, exactly. `-` before anything leaves it out.
- `in:2027`, `in:march`, `in:2026-12`, `in:2026-12-29`, `before:2030-05`, `after:2029`, `at:brook` or `at:"new york"`, `hour:3` or `hour:22-4`, `has:sketch`, `has:place`, `is:pinned`, `is:reply`, `is:night` (written after dark; of a thought that does not say where it was written, from nine in the evening to five in the morning), `weather:rain`.

## How it is quick

- **Words** (`fold.ts`, and `fd_tokens` in SQL, held together by one set of fixtures): lower-cased, without accents, and split at everything that is neither a letter nor a digit. "Don't" is two words, and a run of Chinese or Japanese without punctuation is one, found by its beginning.
- **What answers a query** is defined the plain way, one thought at a time (`match.ts`), which is also what marks the words. **The index** (`index.ts`) answers the same question quickly, and a test holds the two together on random journals and queries.
- **Kept beside the thoughts** (`packages/local/src/search.ts`). The index is made once and written down in chunks of 2,000 entries; from then on it only learns what has changed. Each thought's row has a number that grows with every change on this device (`changed`), and the index asks for the rows after the last one it saw. When the index and the device do not hold the same number of thoughts, it asks which there are.
- **The worker** (`workers/search.worker.ts`) opens the index when the field is first pressed and answers each letter. An answer to a question that has been replaced is dropped. When the journal changes the page asks again.
- **Excluding is by the beginning only**: `-train` does not take away every thought of rain, though `train` finds it.

## Acceptance criteria

- [x] The papers are there by month, with their counts and first words; ten years of them have their room from the start with few in the page; one opens and goes back to its place. (`tests/e2e/papers.spec.ts`)
- [x] A search is answered as it is typed, marks what answered, finds "café" for "cafe", and is there again on the way back. (`tests/e2e/papers.spec.ts`)
- [x] The index answers as the plain definition does. (`tests/unit/search.test.ts`; through the API: `tests/e2e/client-reading.spec.ts`)
- [x] TypeScript and SQL cut a text into the same words. (`tests/unit/search.test.ts`, `tests/db/parity.test.ts`)
- [x] At most 50 ms from a letter to its answer on 200,000 thoughts, and a fling through the papers of forty years without a dropped frame. (`tests/perf/demo.spec.ts`, `tests/perf/sync.spec.ts`)
