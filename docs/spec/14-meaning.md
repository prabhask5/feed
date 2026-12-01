# 14 — Meaning

Search by idea, not only by word, and see the shape of a life's thinking. Off by default. The embedding side runs entirely on the owner's server; nothing leaves it.

## Embeddings (on the server)

- Model: a small multilingual sentence-embedding model run with ONNX Runtime in the Node server (e.g. `multilingual-e5-small` or `bge-small`, 384 dimensions, quantized), downloaded at image build time with a pinned checksum. The choice is benchmarked in the meaning milestone on a fixture set and recorded here.
- The meaning job embeds new and edited thoughts (body plus place name), in batches, at low priority (`nice`), and stores `fd_embeddings` (pgvector, HNSW index). Backfilling 200,000 thoughts must finish within a night on the owner's server (6-core i5, no GPU) and must not starve the app (CPU cap).
- Embeddings are not synced to devices (size); queries go to the server: `fd_related(id, k)`, `fd_search_meaning(text, k)` (the query text is embedded by the server).

## Features

- **Related thoughts** on the thought view: the closest thoughts by meaning from other days, labelled "echoes".
- **Search by meaning**: a toggle in search ("words" / "ideas"). Needs the network; says so when offline and falls back to words.
- **Constellation** (explore): every thought as a dot on paper, laid out in 2D by meaning (UMAP computed on the server by the meaning job, coordinates stored per thought and synced, so the map itself works offline). Clusters are circled in pencil and labelled with their most distinctive words. Colour by year shows how themes drift over time; a time slider replays the life's thinking growing dot by dot. Rendering uses a single canvas with level of detail; 200,000 dots pan and zoom at 60 fps.
- **Themes over time**: in the almanac, the clusters as a stacked pencil stream across years.

## Optional language model

Off by default, and the only feature that sends thought text outside the owner's systems. When the owner configures a provider and key (Anthropic by default) and switches it on, Settings says exactly what is sent and when.

- **Ask your journal**: a question in plain words ("what was I worried about before the move?"); the server retrieves relevant thoughts by meaning and asks the model to answer citing them by date; the answer is shown as a handwritten note with links to every cited thought. Nothing is stored at the provider beyond its own retention policy, stated in Settings.
- **Year letter**: on request, a short letter summarizing a year's thoughts, written to the owner, added to the year book as a separate page (not a thought).
- Each request is shown before it is sent ("this will send 24 thoughts from 2029") with a confirm, unless the owner turns confirmation off.

## Acceptance criteria

- [ ] With meaning off: no model loaded, no embeddings, no meaning UI (e2e + process memory check).
- [ ] Embedding job is idempotent, re-embeds edits, respects the CPU cap, and backfills the seed within the time budget on the CI runner scaled to the owner's server (benchmark recorded).
- [ ] Related and search-by-meaning return sensible neighbours on a labelled fixture set (recall@10 above a threshold recorded in this section by the milestone).
- [ ] Constellation renders 200,000 dots at frame budget and works offline from synced coordinates (performance + e2e).
- [ ] Language model: off by default; with it on, the confirm shows the exact thoughts; cited dates link correctly (e2e with a fake provider). With it off, no request to any provider is ever made (network assertion).
