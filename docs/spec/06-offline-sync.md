# 06 — Offline and sync

Offline is the normal case, not the error case. The app is written as if there were no network and syncs when there is one.

## Local store (`packages/local`)

IndexedDB through a thin typed wrapper (no heavy ORM; `idb` or hand-written). Object stores:

| Store                           | Key            | Holds                                                                                                                                                                                                              | Indexes                                                          |
| ------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `thoughts`                      | `id`           | Every thought's row (spec 04) minus nothing                                                                                                                                                                        | `written_at`, `local_date`, `place_id`, `reply_to`, `deleted_at` |
| `sketches`                      | `id`           | Encoded stroke data, fetched on demand and kept: up to 200 MB of fetched strokes, beyond which those fetched longest ago are let go and fetched again when looked at; a drawing made on the device is never let go | —                                                                |
| `places`, `prompts`, `settings` | `id`           | Mirrors                                                                                                                                                                                                            | —                                                                |
| `outbox`                        | auto-increment | Pending operations in order                                                                                                                                                                                        | —                                                                |
| `meta`                          | key            | Sync cursor (`seq`), schema version, verifier, index snapshot                                                                                                                                                      | —                                                                |
| `search`                        | chunk          | Serialized search index chunks (spec 11)                                                                                                                                                                           | —                                                                |

Beside these, `dead` holds the operations the server refused (below) and `held` the server's newer version of a thought that still has an operation waiting. The verifier of the lock is not in `meta` but in `localStorage`, where it can be read before the first paint (spec 05). The wrapper is hand-written (`packages/local/src/idb.ts`): a transaction is a function, and the promise settles when the transaction has committed.

- **Version 2** of the local store gives every thought a `page` (its `local_date` while it is not in the trash, nothing while it is) and an index on `[page, written_at]`: a page's thoughts in order without the trash, which the feed reads a few rows at a time and counts without reading. The list of pinned thoughts is kept in `meta`, since a boolean cannot be indexed.
- **Version 3** adds `revisions`: the earlier versions of thoughts, kept once fetched (spec 08).
- `navigator.storage.persist()` is requested after the first stamp (iOS Home Screen apps are generally persistent; the result is shown in Settings with what it means).
- Schema upgrades are versioned migrations of the local store, tested from every earlier version.

## Writing

`createThought`, `editThought`, `deleteThought`, `restoreThought`, `pinThought` and `purgeThought` (delete for good) each:

1. Apply to `thoughts` and append the operation to `outbox` **in one IndexedDB transaction**. The call resolves when that transaction commits. That is the moment the thought is saved, and the UI says so only then.
2. Notify the sync worker.

The device counts a thought's `revision` on as the server will, so that a second edit made before the first was sent says it replaces the first, and is not taken for a conflict.

Operations carry an `op_id` (UUIDv7). The server applies an operation through an RPC that records `op_id` in `fd_applied_ops`, so a replay applies once. Creates are insert-or-ignore by `id`.

## Sending

The sync worker sends the outbox in order, one RPC per operation or batched (`fd_apply_ops(ops jsonb)`, up to 100), whenever online and signed in: on launch, on `online`, on visibility, after each write, and with backoff on failure (1 s doubling to 5 min). Classification of failures:

- Network or 5xx: retry, keep order.
- 401: refresh the session; if the refresh token is gone, keep the outbox and show a pencil note "Sign in to send N thoughts"; never drop.
- Nothing is tried while the device says it has no network; the `online` event starts it again.
- `fd_apply_ops` answers each operation by itself: `applied`, `replayed` (its `op_id` was applied before; nothing changes), or `refused` with the reason. A refusal is what the database says about the operation itself (bad data, a rule broken, a thought that is not there, not allowed); it undoes only that operation, and the ones after it still apply. A fault that is not about the operation (a deadlock, a timeout) fails the whole call, which is sent again. A call that is not accepted at all is taken apart and sent one operation at a time to find the one to blame.
- 4xx refusal (validation): move the operation to a **dead-letter** list shown in Settings with the thought, offering edit-and-retry or export. Never silently drop.

## Edits and conflicts

Thoughts are mostly append-only; conflicts are rare and must still be lossless.

- An edit carries the `revision` it was based on. If the server's revision is the same, it applies and increments. If it is higher (edited elsewhere meanwhile), the server **still applies** the edit as a new revision; the version it superseded stays in `fd_thought_revisions`, so nothing is lost, and the thought shows a small "edited on two devices" pencil mark linking to the revisions.
- A delete of a thought edited elsewhere still deletes (into the trash; restorable).

## Pulling

- `fd_pull(since_seq, limit)` returns rows from all synced tables with `seq > since_seq` in `seq` order, plus tombstones. The worker writes each page in one transaction and advances the cursor in the same transaction.
- **First sync** of a large archive streams newest-first in a separate initial pass (`fd_pull_initial(before_written_at, limit)`) so the feed shows today within a second, then the `seq` pass continues in the background. The feed indicates "still unpacking older pages" on the scrubber, never with a spinner over content.
- Rows that have a pending outbox operation ignore incoming changes until the operation is acknowledged. The server's version is held meanwhile. When the operation is applied, the version that results arrives by the pull; when it is refused, the held version is what the device then shows (the owner's words are in the dead letter).
- The first page of `fd_pull_initial` also carries the small tables whole and the server's `seq` as it stood; when the last page is in, the pull by `seq` starts from there, so what changed while the device was unpacking is not missed. The first sync includes the trash. An interrupted first sync goes on from the page it had reached.
- The device talks to Supabase itself (PostgREST RPCs with the owner's access token, which the sync worker gets from `GET /api/v1/auth/session`); thoughts do not pass through Feed's own server.
- **What arrives while the owner is looking** goes onto the page at once when that moves nothing on screen (the feed holds the row at the top of the window where it is), and otherwise waits behind a pencil note, "2 changes from another device: show" (spec 07). What the owner has just written is shown at once.
- **Local schema 4** adds `changed` to a thought's row and an index on it: a number that grows each time the row is written on this device, by whatever wrote it. It is how the search index (spec 11) asks for what is new. It is the device's own and is never sent.
- **Places and settings** are mirrors with operations of their own (spec 10). A pulled place whose name has changed tells every open screen to read its thoughts again.
- **A thought that is gone.** A device that was away while a thought was thrown away and deleted for good hears only that it is no more. The feed then has fewer thoughts than it had, and reads the days it has drawn again; a read of a day that was under way when the day changed is not trusted, and is made once more. (`tests/e2e/thought.spec.ts` "a device that was away…")
- **Every request ends**: after a minute at most, and at once when the network goes (`mortal` in `packages/local/src/supabase.ts`). One that was under way as the network went can stay unanswered for ever, and the engine, which does one thing at a time, would wait for it with a full outbox until the app was opened again.
- **Whether there is a network** is what the page says: the sync worker is told when the page sees it come and go, and does not rely on its own reading.
- **Realtime**: one channel for `fd_thoughts` (and settings) while the app is visible; an event triggers a pull rather than being applied directly (keeps one code path). The listener is a small Phoenix-channel client of Feed's own (`packages/local/src/supabase.ts`), not a library. It also pulls once when the subscription is confirmed, which takes a few seconds in which a change may have gone by, and it stops while there is no network. The channel is a hint and not a promise: while it listens, the device also pulls every 15 seconds (`QUIET_PULL_MS`), so a change the channel did not carry is on screen within that; and a subscription the server reports it could not set up (`system`, status `error`) is joined again.
- Sketch stroke data is not in the pull; it is fetched by id when a sketch scrolls near the viewport, then kept.

## Multi-tab and multi-device

- Every tab starts a sync worker; only the one that holds a lock (the Web Locks API, `feed-sync`) runs the engine, so there is one sender for one outbox and one cursor. When the leader's tab closes the lock passes to another. A tab that wrote something, came back to the screen or found the network says so on a `BroadcastChannel`, and the store says on another which thoughts changed, so every tab shows the same.
- Devices: any number; each converges to the same archive. Presence is not shown (a journal is not a collaboration).

## Acceptance criteria

- [x] A thought written offline is in IndexedDB before the stamp animation finishes, survives killing the app (e2e: offline, write, close the context, reopen, still there), and reaches the server exactly once when online (db count). (`tests/e2e/sync.spec.ts` "a thought written offline"; `tests/unit/local.test.ts`)
- [x] 1,000 thoughts written offline across two devices, then both online: both devices and the server hold exactly the 2,000 thoughts, in the same order (e2e with two contexts). (`tests/e2e/sync.spec.ts` "thoughts written offline on two devices": 1,000 each in Chromium desktop, 100 each in the other browsers; `tests/unit/local.test.ts` does the thousand always)
- [x] Replaying any outbox operation twice changes nothing the second time (db test per operation). (`tests/db/sync.test.ts`)
- [x] Concurrent edits on two offline devices: both versions survive (one current, one revision) and the mark is shown (e2e). (`tests/unit/local.test.ts` "a thought with an operation waiting"; `tests/db/sync.test.ts`; the mark on the page: `tests/e2e/sync.spec.ts` "an edit made elsewhere", where the other devices' edits are sent as operations)
- [x] A refused operation lands in the dead-letter list and is never dropped (unit + e2e). (`tests/unit/local.test.ts`; `tests/e2e/sync.spec.ts` "a thought the server refuses")
- [x] First sync of the 200,000-thought seed: today's page renders within the time-to-first-page budget while the rest streams (performance test, spec 17). (`tests/perf/sync.spec.ts`)
- [x] Local store upgrades from every earlier schema version keep every thought and outbox entry (unit tests with fixture databases). (`tests/unit/local.test.ts` "a store of every earlier version"; version 1 is the first, so the test has no earlier version to open yet and runs over each as it comes)
- [x] Two tabs: one outbox, no duplicate sends (e2e). (`tests/e2e/sync.spec.ts` "two tabs share one outbox")
