# 14 — Meaning

Search by idea, not only by word, and see the shape of a life's thinking. Off by default. It runs entirely on the owner's server; nothing leaves it.

## Embeddings (on the server)

- Model: a small multilingual sentence-embedding model run with ONNX Runtime in the Node server (e.g. `multilingual-e5-small` or `bge-small`, 384 dimensions, quantized), downloaded at image build time with a pinned checksum. The choice is benchmarked in the meaning milestone on a fixture set and recorded here.
- The meaning job embeds new and edited thoughts (body plus place name), in batches, at low priority (`nice`), and stores `fd_embeddings` (pgvector, HNSW index). Backfilling 200,000 thoughts must finish within a night on the owner's server (6-core i5, no GPU) and must not starve the app (CPU cap).
- Embeddings are not synced to devices (size); queries go to the server: `fd_related(id, k)`, `fd_search_meaning(text, k)` (the query text is embedded by the server).

## Features

- **Related thoughts** on the thought view: the closest thoughts by meaning from other days, labelled "echoes".
- **Search by meaning**: a toggle in search ("words" / "ideas"). Needs the network; says so when offline and falls back to words.
- **Constellation** (explore): every thought as a dot on paper, laid out in 2D by meaning (UMAP computed on the server by the meaning job, coordinates stored per thought and synced, so the map itself works offline). Clusters are circled in pencil and labelled with their most distinctive words. Colour by year shows how themes drift over time; a time slider replays the life's thinking growing dot by dot. Rendering uses a single canvas with level of detail; 200,000 dots pan and zoom at 60 fps.
- **Themes over time**: in the almanac, the clusters as a stacked pencil stream across years.

## As built: the model, the job and the questions

- **The model is `all-MiniLM-L6-v2`, quantized to 8 bits** (384 dimensions, 23 MB, Apache-2.0), run with `onnxruntime-node`; its tokenizer is `@huggingface/tokenizers`. It was chosen on `tests/fixtures/meaning.json`: 129 invented thoughts in twelve themes (the sea, sleep, cooking, work, the garden, money, music, family, reading, pets, trains, health), written as a journal is, so that thoughts of one theme share an idea and few words; nine of them are in Spanish, French and Japanese. Measured on 2026-12-02 on an Apple-silicon laptop, two threads (`pnpm model:bench`):

  | Model (quantized ONNX)  | Size   | Recall@10 | English | Other languages | Thoughts a second |
  | ----------------------- | ------ | --------- | ------- | --------------- | ----------------- |
  | `multilingual-e5-small` | 118 MB | 0.29      | 0.27    | 0.47            | 375               |
  | `bge-small-en-v1.5`     | 34 MB  | 0.32      | 0.33    | 0.26            | 477               |
  | `all-MiniLM-L6-v2`      | 23 MB  | 0.34      | 0.35    | 0.21            | 918               |

  By chance recall@10 would be 0.08. All three are far from perfect on short, oblique lines ("Signal failure at the junction" and "A window seat and three hours of fields going by" are both about trains, and no small model knows it); what they find is nonetheless of the thought's kind more often than not at the top. The smallest and fastest is also the best on English, which is what the journal is written in. **It is weak in other languages**: an owner who writes in several should have `multilingual-e5-small` instead (a manifest of its own in `FEED_MODEL_DIR`; every thought is then read again, because an embedding remembers which model made it).

- **The threshold**: recall@10 on the fixture of at least **0.30** (`tests/model/model.test.ts`; measured as the server runs the model: 0.34).
- **One thought at a time.** A quantized model scales its numbers by what it is given, so a text's vector depended a little on what it was batched with (0.99 alike). Each text is run alone; a thought's vector is its own, and reading is still 380 thoughts a second at half the processor.
- **The files are not in the repository.** `apps/web/model/model.json` names them, their source and revision, and their SHA-256. `pnpm model` fetches and checks them; the full image's build does the same in a stage of its own, and puts them at `/app/model`, which it tells the server through `FEED_IMAGE_MODEL_DIR`; `FEED_MODEL_DIR` names another folder, and an empty one (as a compose file passes it) changes nothing. The lite image has neither the model nor the runtime's library, and says "not available".
- **The job** (`lib/server/meaning/job.ts`) looks every minute. Off, it asks for the owner's switch and nothing else. On, it reads thoughts that have words and no embedding by this model of their present version (so an edit is read again, and another model reads everything), thirty-two at a time, and after each batch rests long enough to keep to its share of the processor (`FEED_MEANING_CPU`, a half: as long resting as working) on half the processors (`FEED_MEANING_THREADS`). A run lasts under a minute; the next goes on. The model is loaded when there is first something to read or to answer, and let go after ten minutes unused, or at once when meaning is switched off (the next time the app asks how it stands, and within a minute in any case).
- **The time budget**: 200,000 thoughts in a night of eight hours is seven a second. Measured at half the processor on two threads: 380 a second on the laptop (200,000 in nine minutes); the CI runner's number is in the `model-results` of each run. The test fails under 35 a second, five times what the night needs.
- **pgvector** (migration 0009): `fd_embeddings` (`vector(384)`, HNSW, cosine), `fd_related`, `fd_search_meaning`, `fd_meaning_status`, and for the job `fd_meaning_todo`. All of it is skipped where the database does not offer the extension, and the server runs the migration again when meaning is switched on, in case it has been added.
- **The questions** (`/api/v1`): `GET /meaning` (the switch, whether it is available here and why not, how many thoughts have been read, whether the model is in memory), `POST /meaning/read` (begin now, not within the minute; Settings asks it when the switch goes on), `GET /thoughts/:id/related`, `POST /search/meaning`. The last two are refused (409) while meaning is off.
- **Nothing leaves the server.** The model is a file and the runtime a library; the image's smoke test reads a thought with it in a container that has no network at all.

## As built: the screens

- **Nothing of meaning is on screen while it is off**: no echoes, no "ideas", no constellation door, no themes.
- **Echoes.** A thought's sheet asks the server for the five thoughts of other days nearest to it, and lists them below everything else on the sheet ("an echo: …", each a way to that thought), so that nothing moves when they arrive. No network, no echoes; nothing is said.
- **Ideas in search.** "words" and "ideas" beside the filters. By ideas the query goes to the server when the typing has rested for a third of a second; the thirty nearest are one list, nearest first, with no highlighting (there may be no word in common), and the histogram counts them by year. When the server cannot be asked, it says so and the answers are by words.
- **The constellation** is a doorway of Explore.
  - **Laid out on the server** (`lib/server/meaning/map.ts`): UMAP (`umap-js`, seeded, cosine) lays out a sample of up to 2,000 thoughts in 1.7 s, and every other thought is put among the five sample thoughts nearest to it in meaning (1 ms each: 200,000 in under four minutes of work, at the job's share of the processor). The sample is laid out again when twice as many thoughts have been read, and everything is then placed again.
  - **Where a thought is, is kept beside its embedding** (`fd_embeddings.map_x`, `map_y`; migration 0010), not on the thought: placing 200,000 thoughts would otherwise look to every device like 200,000 thoughts that changed. `fd_thoughts.map_x` and `map_y` of the first migration are not used.
  - **A device fetches the sheet whole and keeps it** (`GET /api/v1/meaning/map`: 22 bytes a thought, its id, x and y in sixteen bits each, and its day counted from 1970; 4.4 MB for 200,000). What was kept is shown at once, with or without a network; the server's is fetched when there is one, and replaces it if it was laid out again or holds more.
  - **Drawn in a worker** into a bitmap that the page only shows. While a finger moves, the page moves that bitmap by a transform and asks for another; the points never touch the main thread. A point is a pixel and a half with the whole sheet in view and grows as it is come closer to (up to forty times). One finger moves the sheet, two or the wheel bring it closer, a tap on a point opens that thought; arrow keys, plus, minus and zero do the same from the keyboard.
  - **Gatherings** are found on the device (k-means on a sample of the sheet, up to twelve), circled in pencil with the art toolkit, and named by the two words that set each apart: written in many of its thoughts and in few of the others'. They are listed under the sheet, each a way to that part of it.
  - **Colour is the year**, from the oldest ink through ochre to the newest. **The slider** draws only thoughts up to a day; "play it back" runs it from the first day to the last in ten seconds.
  - **The demo has no server**: on `/design/constellation` the worker sets the demo's thoughts down by their tags, which is what the frame budget is measured on (`?archive=large`).
- **Themes over time**, at the foot of the almanac's life: each gathering a band of pencil across the years, by how many of its thoughts were written in each.
- **Measured** (`tests/perf/constellation.spec.ts`, 200,172 points, moved and brought closer for six seconds, laptop): frames p95 0.3 ms and worst 5.3 ms, no long task, 389 pictures drawn by the worker at about 44 ms each.

## No language model

Feed has no language-model features: no chat with the journal, no summaries, no generated text, no provider keys in configuration. Everything in this section is retrieval and layout computed on the owner's server. This is the owner's decision and is not reopened without them.

## Acceptance criteria

- [x] With meaning off: no model loaded, no embeddings, no meaning UI (e2e + process memory check). (`tests/e2e/meaning.spec.ts`: the server says the model is not in memory and nothing has been read; `tests/unit/meaning-job.test.ts` "with meaning off loads no model"; the process-memory number is not measured, the model's presence in memory is)
- [x] Embedding job is idempotent, re-embeds edits, respects the CPU cap, and backfills the seed within the time budget on the CI runner scaled to the owner's server (benchmark recorded). (`tests/unit/meaning-job.test.ts`; `tests/db/meaning.test.ts`; `tests/model/model.test.ts` "reads fast enough at half the processor…")
- [x] Related and search-by-meaning return sensible neighbours on a labelled fixture set (recall@10 above a threshold recorded in this section by the milestone). (`tests/model/model.test.ts`: recall@10 of 0.34 against a threshold of 0.30; `tests/e2e/meaning.spec.ts`: on screen and through the API, the nearest is of the thought's kind, and most of the three)
- [x] Constellation renders 200,000 dots at frame budget and works offline from synced coordinates (performance + e2e). (`tests/perf/constellation.spec.ts`; `tests/e2e/meaning.spec.ts` (fetched from the server, then shown with no network); `tests/unit/constellation.test.ts`, `tests/unit/meaning-map.test.ts`, `tests/db/meaning.test.ts` "the constellation and the database")
- [x] The meaning job and its queries make no outbound request except to Supabase (network assertion on the container with place and weather off). (`tests/image/smoke.sh`: the full image reads a thought in a container with no network)
