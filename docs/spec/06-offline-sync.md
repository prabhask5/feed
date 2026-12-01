# 06 — Offline and sync

Offline is the normal case, not the error case. The app is written as if there were no network and syncs when there is one.

## Local store (`packages/local`)

IndexedDB through a thin typed wrapper (no heavy ORM; `idb` or hand-written). Object stores:

| Store                           | Key            | Holds                                                                                        | Indexes                                                          |
| ------------------------------- | -------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `thoughts`                      | `id`           | Every thought's row (spec 04) minus nothing                                                  | `written_at`, `local_date`, `place_id`, `reply_to`, `deleted_at` |
| `sketches`                      | `id`           | Encoded stroke data, fetched on demand and kept (LRU beyond 200 MB, never evicting unsynced) | —                                                                |
| `places`, `prompts`, `settings` | `id`           | Mirrors                                                                                      | —                                                                |
| `outbox`                        | auto-increment | Pending operations in order                                                                  | —                                                                |
| `meta`                          | key            | Sync cursor (`seq`), schema version, verifier, index snapshot                                | —                                                                |
| `search`                        | chunk          | Serialized search index chunks (spec 11)                                                     | —                                                                |

- `navigator.storage.persist()` is requested after the first stamp (iOS Home Screen apps are generally persistent; the result is shown in Settings with what it means).
- Schema upgrades are versioned migrations of the local store, tested from every earlier version.

## Writing

`createThought`, `editThought`, `deleteThought`, `restoreThought`, `pinThought` each:

1. Apply to `thoughts` and append the operation to `outbox` **in one IndexedDB transaction**. The call resolves when that transaction commits. That is the moment the thought is saved, and the UI says so only then.
2. Notify the sync worker.

Operations carry an `op_id` (UUIDv7). The server applies an operation through an RPC that records `op_id` in `fd_applied_ops`, so a replay applies once. Creates are insert-or-ignore by `id`.

## Sending

The sync worker sends the outbox in order, one RPC per operation or batched (`fd_apply_ops(ops jsonb)`, up to 100), whenever online and signed in: on launch, on `online`, on visibility, after each write, and with backoff on failure (1 s doubling to 5 min). Classification of failures:

- Network or 5xx: retry, keep order.
- 401: refresh the session; if the refresh token is gone, keep the outbox and show a pencil note "Sign in to send N thoughts"; never drop.
- 4xx refusal (validation): move the operation to a **dead-letter** list shown in Settings with the thought, offering edit-and-retry or export. Never silently drop.

## Edits and conflicts

Thoughts are mostly append-only; conflicts are rare and must still be lossless.

- An edit carries the `revision` it was based on. If the server's revision is the same, it applies and increments. If it is higher (edited elsewhere meanwhile), the server **still applies** the edit as a new revision; the version it superseded stays in `fd_thought_revisions`, so nothing is lost, and the thought shows a small "edited on two devices" pencil mark linking to the revisions.
- A delete of a thought edited elsewhere still deletes (into the trash; restorable).

## Pulling

- `fd_pull(since_seq, limit)` returns rows from all synced tables with `seq > since_seq` in `seq` order, plus tombstones. The worker writes each page in one transaction and advances the cursor in the same transaction.
- **First sync** of a large archive streams newest-first in a separate initial pass (`fd_pull_initial(before_written_at, limit)`) so the feed shows today within a second, then the `seq` pass continues in the background. The feed indicates "still unpacking older pages" on the scrubber, never with a spinner over content.
- Rows that have a pending outbox operation ignore incoming changes until the operation is acknowledged.
- **Realtime**: one channel for `fd_thoughts` (and settings) while the app is visible; an event triggers a pull rather than being applied directly (keeps one code path).
- Sketch stroke data is not in the pull; it is fetched by id when a sketch scrolls near the viewport, then kept.

## Multi-tab and multi-device

- Tabs share one sync worker (SharedWorker where available, otherwise a `BroadcastChannel` leader election), one outbox and one cursor.
- Devices: any number; each converges to the same archive. Presence is not shown (a journal is not a collaboration).

## Acceptance criteria

- [ ] A thought written offline is in IndexedDB before the stamp animation finishes, survives killing the app (e2e: offline, write, close the context, reopen, still there), and reaches the server exactly once when online (db count).
- [ ] 1,000 thoughts written offline across two devices, then both online: both devices and the server hold exactly the 2,000 thoughts, in the same order (e2e with two contexts).
- [ ] Replaying any outbox operation twice changes nothing the second time (db test per operation).
- [ ] Concurrent edits on two offline devices: both versions survive (one current, one revision) and the mark is shown (e2e).
- [ ] A refused operation lands in the dead-letter list and is never dropped (unit + e2e).
- [ ] First sync of the 200,000-thought seed: today's page renders within the time-to-first-page budget while the rest streams (performance test, spec 17).
- [ ] Local store upgrades from every earlier schema version keep every thought and outbox entry (unit tests with fixture databases).
- [ ] Two tabs: one outbox, no duplicate sends (e2e).
