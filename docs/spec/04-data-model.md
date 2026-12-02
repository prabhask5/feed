# 04 — Data model

All objects live in `public` with the prefix `fd_`. Every table has `user_id uuid not null default auth.uid()` (cascade from `auth.users`) and RLS `user_id = auth.uid()`. Every synced table has `seq bigint` set from one sequence `fd_seq` by trigger on every insert and update, which is the pull cursor (spec 06). A transaction that writes a synced table first takes a lock that it holds until it commits (`fd_seq_lock`, a statement trigger, so the lock is taken before any row is), so writers go one at a time and the order of their seqs is the order of their commits: a reader that has pulled up to a seq will never see a lower one arrive.

## Tables

| Table                          | Holds                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `fd_thoughts`                  | One row per thought (below)                                                                                                                 |
| `fd_thought_revisions`         | Every earlier version of a thought's text and sketch reference                                                                              |
| `fd_sketches`                  | Stroke data for a sketch, encoded (spec 09)                                                                                                 |
| `fd_places`                    | Resolved places, shared by thoughts written in the same spot                                                                                |
| `fd_api_tokens`                | API tokens for integrations (spec 05): a name, the SHA-256 of the token, and its first characters. The hash is readable by the server alone |
| `fd_embeddings`                | `vector(384)` per thought, when meaning is on (spec 14)                                                                                     |
| `fd_settings`                  | One row: theme, place and weather switches, sparks, meaning, lock timeout                                                                   |
| `fd_prompts`                   | Built-in and the owner's own prompts (spec 13)                                                                                              |
| `fd_devices`, `fd_auth_events` | Signed-in devices, sign-in log                                                                                                              |
| `fd_push_subscriptions`        | Web push endpoints                                                                                                                          |
| `fd_applied_ops`               | Outbox operation ids already applied (idempotency)                                                                                          |
| `fd_tombstones`                | Ids of thoughts purged from the trash, so offline devices learn of it                                                                       |
| `fd_schema_version`            | Applied migrations                                                                                                                          |

### `fd_thoughts`

| Column                     | Type                    | Notes                                                                                             |
| -------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------- |
| `id`                       | `uuid`                  | Client-made UUIDv7                                                                                |
| `body`                     | `text`                  | Plain text, ≤ 20,000 characters; may be empty when there is a sketch                              |
| `sketch_id`                | `uuid null`             | → `fd_sketches`                                                                                   |
| `written_at`               | `timestamptz`           | The moment the thought was stamped (device clock at stamp time); editable for backdating          |
| `tz`                       | `text`                  | IANA time zone of the device when stamped, e.g. `America/New_York`. All day/hour grouping uses it |
| `local_date`               | `date`                  | Generated: `(written_at at time zone tz)::date`; the page the thought belongs to                  |
| `lat`, `lng`               | `double precision null` | Rounded to 5 decimals (~1 m)                                                                      |
| `accuracy_m`               | `real null`             | Reported accuracy                                                                                 |
| `place_id`                 | `uuid null`             | → `fd_places`                                                                                     |
| `weather`                  | `jsonb null`            | `{code, temp_c, is_day, source: "live"\|"archive"}`                                               |
| `reply_to`                 | `uuid null`             | → `fd_thoughts`: a reply to a past thought (spec 13)                                              |
| `prompt_id`                | `uuid null`             | The prompt that sparked it                                                                        |
| `map_x`, `map_y`           | `real null`             | Constellation coordinates from the meaning job (spec 14); synced so the map works offline         |
| `pinned`                   | `boolean`               | Clipped to the inside cover (spec 07)                                                             |
| `source`                   | `text`                  | `app`, `shortcut`, `api`, `import:<format>`                                                       |
| `revision`                 | `int`                   | Starts at 1; incremented by every edit                                                            |
| `created_at`, `updated_at` | `timestamptz`           | Server times                                                                                      |
| `deleted_at`               | `timestamptz null`      | In the trash                                                                                      |
| `seq`                      | `bigint`                | Pull cursor                                                                                       |

Hashtags: `#word` in the body is a tag, extracted by one rule shared by SQL (`fd_tags`) and TypeScript (`packages/shared/src/tags.ts`), parity tested, and kept in the generated column `tags` (`text[]`, GIN). A tag is `#` and up to 64 characters that are neither white space nor punctuation (underscore allowed), where the `#` opens the text or follows a space, a tab, a line break or an opening bracket or quotation mark; tags are lower-cased and listed once. The character classes are spelled out in both places, because `\\s` and `\\w` mean different things in different database locales.

Full-text: the generated column `search`, a `tsvector` with the `simple` configuration over the body without its accents (`fd_unaccent`, an immutable wrapper of the `unaccent` extension), so names and other languages work; GIN index; used by the API and server-side features. The app searches locally (spec 11).

### Time zones

A thought's day, hour and weekday are always those of its own `tz`. A thought written at 11:50 pm in Tokyo belongs to that Tokyo day, even when read in New York. Statistics by hour or day use local values. Sorting uses `written_at`. A page header for a day whose thoughts span several zones shows each zone once.

### Revisions

Editing a thought writes the previous `body`, `sketch_id`, `written_at` and `place_id` to `fd_thought_revisions` (by trigger) and increments `revision`. Revisions are never edited. Deleting a thought for good deletes its revisions.

### Deletes

Soft delete into the trash (`deleted_at`), restorable for 30 days, then purged by the server job with a tombstone row (`fd_tombstones`) so devices that were offline learn of it. Sketches with no thought left are purged with it.

## Sync functions (migration 0002)

- `fd_apply_ops(ops jsonb)` applies up to 100 of a device's operations in order, each exactly once (spec 06), and `fd_apply_op` is one of them. `fd_pull(since_seq, lim)` and `fd_pull_initial(before_written_at, before_id, lim)` are the two pulls. All run as the caller, under row level security.
- `fd_thoughts.edit_conflict` is set when an edit arrives that was made on a version since replaced.
- The time zone of a thought is checked by trying it (`fd_known_tz`): it must be a zone's name, not an offset or a rule written out. The first migration looked it up in `pg_timezone_names`, which cost about 40 ms a thought.

## The trash (migration 0003)

- `thought.purge` is an operation of `fd_apply_ops`: it deletes the thought for good, its revisions with it, and leaves a tombstone. A thought that is already gone is not refused.
- `fd_purge(days)` empties the trash of what has been in it for that long (thirty days) and forgets older applied operations. Only the service role may call it; the server does, hourly.

## Sketches (migration 0004)

- `sketch.create` is an operation of `fd_apply_ops`: it keeps a drawing once, by id. A thought that points at a drawing that never arrived is refused (the foreign key), not saved pointing at nothing.
- A sketch belongs to one thought: `thought.purge` and the purge job delete it with its thought.

## Places and settings (migration 0005)

- Operations: `place.create` (once, by id), `place.rename` (the name becomes the owner's), `place.clear` (the place's coordinates and those of its thoughts), `thought.locate` (fills a thought that has no coordinates and no place), `thought.unlocate`, `settings.set`.
- A place given to a thought that had none completes its stamp and writes no revision; changing a thought's place from one to another is an edit, as before.

## Meaning (migrations 0009 and 0010, where the database has pgvector)

- `fd_embeddings`: for each thought read by the model, the model's name, the thought's revision, its `vector(384)` (HNSW, cosine), and where it is on the constellation's sheet (`map_x`, `map_y`, `mapped_at`). The owner reads; only the server writes.
- `fd_map_atlas`: one row for each owner, the sample of thoughts the sheet was laid out from and where each is.
- For the owner: `fd_related`, `fd_search_meaning`, `fd_meaning_status`, `fd_map_page`, `fd_map_status`. For the server alone: `fd_meaning_todo`, `fd_map_sample`, `fd_map_vectors`, `fd_map_unplaced`, `fd_map_place`.
- `fd_thoughts.map_x` and `map_y` are not used: a thought's place on the sheet is not a change to the thought.

## Nudges (migration 0008)

- `fd_settings.nudge_from` and `nudge_to` (hours, `from < to`), `nudge_days` (`smallint[]`, 0 is Monday), `nudge_tz` (a known time zone). `settings.set` takes them.

## The prompt deck (migration 0007)

- `fd_settings.prompts` (`off`, `sometimes`, `always`) and `fd_settings.retired_prompts` (`uuid[]`).
- The two hundred built-in cards, with ids made from their words (`md5('feed prompt: ' || text)::uuid`).
- The operation `prompt.create`; `settings.set` takes the two new settings, the list of retired cards whole.

## The words of a text (migration 0006)

`fd_tokens(text)` gives the words of a text as search sees them (spec 11): the same rule as `packages/shared/src/search/fold.ts`, held to it by `tests/fixtures/tokens.json`.

## Acceptance criteria

- [x] Migrations create every table, index, trigger and policy above; re-running them changes nothing (db test). (`tests/db/migrations.test.ts`)
- [x] RLS: another user's token reads and writes nothing (db test). (`tests/db/thoughts.test.ts`)
- [x] `seq` strictly increases across inserts and updates in concurrent transactions; a pull by `seq` never misses a committed row (db test with concurrent writers, which must use commit-order safety, e.g. assigning `seq` in a deferred trigger under an advisory lock, or an equivalent proven by the test). (`tests/db/seq.test.ts`)
- [x] `local_date` and hour grouping are correct across DST changes and zones (parity fixtures: TS and SQL agree). (`tests/unit/parity.test.ts`, `tests/db/parity.test.ts`, on `tests/fixtures/time-zones.json`)
- [x] Tag extraction agrees between TS and SQL on the fixture set (unicode, punctuation, `#` inside URLs ignored). (`tests/unit/parity.test.ts`, `tests/db/parity.test.ts`, on `tests/fixtures/tags.json`)
- [x] An edit writes exactly one revision; revisions cannot be updated (db test). (`tests/db/thoughts.test.ts`)
