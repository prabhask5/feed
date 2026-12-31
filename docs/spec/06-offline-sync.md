# 06 — Offline and sync

Offline is the normal case, not the error case. The app is written as if there were no network and syncs when there is one.

## Local store (`packages/local`)

IndexedDB through a thin typed wrapper (no heavy ORM; `idb` or hand-written). Object stores:

| Store                           | Key            | Holds                                                                                                                                                                | Indexes                                                          |
| ------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `thoughts`                      | `id`           | Every thought's row (spec 04) minus nothing                                                                                                                          | `written_at`, `local_date`, `place_id`, `reply_to`, `deleted_at` |
| `sketches`                      | `id`           | The strokes of drawings (spec 09), fetched when looked at and kept: up to 200 MB, beyond which those fetched longest ago are let go and fetched again when looked at | —                                                                |
| `places`, `prompts`, `settings` | `id`           | Mirrors                                                                                                                                                              | —                                                                |
| `outbox`                        | auto-increment | Pending operations in order                                                                                                                                          | —                                                                |
| `meta`                          | key            | Sync cursor (`seq`), schema version, verifier, index snapshot                                                                                                        | —                                                                |
| `search`                        | chunk          | Serialized search index chunks (spec 11)                                                                                                                             | —                                                                |

Beside these, `dead` holds the operations the server refused (below) and `held` the server's newer version of a thought that still has an operation waiting. The verifier of the lock is not in `meta` but in `localStorage`, where it can be read before the first paint (spec 05). The wrapper is hand-written (`packages/local/src/idb.ts`): a transaction is a function, and the promise settles when the transaction has committed.

- **The versions of the local store** are in `packages/local/src/schema.ts`, each an upgrade of the one before: 2 gives a thought its `page` (its `local_date` while it is not thrown away) and an index on `[page, written_at]`, so that a day is read in order and counted without reading it; 3 adds `revisions`, the earlier versions of thoughts, kept once fetched; 4 gives a thought `changed`, a number that grows each time its row is written on this device, by whatever wrote it, which is how the search index (spec 11) and the counts (specs 11, 12) ask for what is new; 5 lets go of what the almanac kept.
- `navigator.storage.persist()` is asked for after the first thought is printed.
- Schema upgrades are versioned migrations of the local store, tested from every earlier version.

## Writing

`createThought`, `editThought`, `deleteThought`, `restoreThought`, `pinThought` and `purgeThought` (delete for good) each:

1. Apply to `thoughts` and append the operation to `outbox` **in one IndexedDB transaction**. The call resolves when that transaction commits. That is the moment the thought is saved, and the UI says so only then.
2. Notify the sync worker.

The device counts a thought's `revision` on as the server will, so that a second edit made before the first was sent says it replaces the first, and is not taken for a conflict.

Operations carry an `op_id` (UUIDv7). The server applies an operation through an RPC that records `op_id` in `fd_applied_ops`, so a replay applies once. Creates are insert-or-ignore by `id`.

## Sending

The sync worker sends the outbox in order, one RPC per operation or batched (`fd_apply_ops(ops jsonb)`, up to 100), whenever online and signed in: on launch, on `online`, on visibility, after each write, and with backoff on failure (1 s doubling to 30 s). Classification of failures:

- Network or 5xx: retry, keep order.
- 401: refresh the session; if the refresh token is gone, keep the outbox and say so: _You are signed out. Sign in to send 2 things._ Everything on the device can still be read; never drop.
- Nothing is tried while the device says it has no network; the `online` event starts it again.
- `fd_apply_ops` answers each operation by itself: `applied`, `replayed` (its `op_id` was applied before; nothing changes), or `refused` with the reason. A refusal is what the database says about the operation itself (bad data, a rule broken, a thought that is not there, not allowed); it undoes only that operation, and the ones after it still apply. A fault that is not about the operation (a deadlock, a timeout) fails the whole call, which is sent again. A call that is not accepted at all is taken apart and sent one operation at a time to find the one to blame.
- 4xx refusal (validation): the operation is put aside in `dead`, the thought stays on its paper, and its page says why, with a way to correct and send it or copy it (spec 07). Never dropped.

## Edits and conflicts

Thoughts are mostly append-only; conflicts are rare and must still be lossless.

- An edit carries the `revision` it was based on. If the server's revision is the same, it applies and increments. If it is higher (edited elsewhere meanwhile), the server **still applies** the edit as a new revision; the version it superseded stays in `fd_thought_revisions`, so nothing is lost, and the thought's page says that it was edited on two devices, with the version before beside it.
- A delete of a thought edited elsewhere still deletes (into the trash; restorable).

## Pulling

- `fd_pull(since_seq, limit)` returns rows from all synced tables with `seq > since_seq` in `seq` order, plus tombstones. The worker writes each page in one transaction and advances the cursor in the same transaction.
- **First sync** of a large journal comes newest first in a pass of its own (`fd_pull_initial(before_written_at, before_id, limit)`), a hundred thoughts in the first page and more in those after, so that today's paper is there within a second (the page after it waits a moment, so that it can be read); then the pull by `seq` goes on from where the journal stood. Meanwhile there is a blank page to write on, and a small rotary press beside the count of the papers brought in so far (spec 23).
- Rows that have a pending outbox operation ignore incoming changes until the operation is acknowledged. The server's version is held meanwhile. When the operation is applied, the version that results arrives by the pull; when it is refused, the held version is what the device then shows (the owner's words are in the dead letter).
- The first page of `fd_pull_initial` also carries the small tables whole and the server's `seq` as it stood; when the last page is in, the pull by `seq` starts from there, so what changed while the device was unpacking is not missed. The first sync includes the trash. An interrupted first sync goes on from the page it had reached.
- The device talks to Supabase itself (PostgREST RPCs with the owner's access token, which the sync worker gets from `GET /api/v1/auth/session`); thoughts do not pass through Feed's own server.
- **What arrives while the owner is reading** waits behind a message, _Two more from another device._ with _Show_ (spec 07). What moves nothing happens in its place, with a light around it for a moment: the count on the blank page, a story whose words have changed, a day in the archive. What the owner has just done is shown at once.
- **The same words changed on two devices**: both versions are kept (the later one is on the page), and each device says so once, _Changed on two devices._ with _Look_.
- **Whether there is signal** is said once, _No signal._; then a small sign stays with how many changes wait, and _Back online._ says how many went. A server that does not answer while there is signal is given three seconds, and is then said to be away, with _Try now_: ink runs on it while the server is asked, and if that is still away the message stays.
- **Places and settings** are mirrors with operations of their own (spec 10). A pulled place whose name has changed tells every open screen to read again. Settings that arrive are taken up at once, except those that have a change of this device's own waiting to be sent.
- **Every request ends**: after a minute at most, and at once when the network goes (`mortal` in `packages/local/src/supabase.ts`). One that was under way as the network went can stay unanswered for ever, and the engine, which does one thing at a time, would wait for it with a full outbox until the app was opened again.
- **Whether there is a network** is what the page says: the sync worker is told when the page sees it come and go, and does not rely on its own reading.
- **Realtime**: one channel for `fd_thoughts`, `fd_places` and `fd_settings` while the app is visible; an event triggers a pull rather than being applied directly (keeps one code path). The listener is a small Phoenix-channel client of Feed's own (`packages/local/src/supabase.ts`), not a library. It also pulls once when the subscription is confirmed, which takes a few seconds in which a change may have gone by, and it stops while there is no network, and after half a minute out of sight. Of several tabs one listens for all, for as long as any of them is looked at. The channel is a hint and not a promise: while it listens, the device also pulls every 30 seconds (`QUIET_PULL_MS`), so a change the channel did not carry is on screen within that; and a subscription the server reports it could not set up (`system`, status `error`) is joined again.
- The strokes of a drawing are not in the pull; they are fetched by id when the drawing is looked at, then kept (spec 09).

## Multi-tab and multi-device

- Every tab starts a sync worker; only the one that holds a lock (the Web Locks API, `feed-sync`) runs the engine, so there is one sender for one outbox and one cursor. When the leader's tab closes the lock passes to another. A tab that wrote something, came back to the screen or found the network says so on a `BroadcastChannel`, and the store says on another which thoughts changed, so every tab shows the same.
- Devices: any number; each converges to the same archive. Presence is not shown (a journal is not a collaboration).

## Acceptance criteria

- [x] Whatever way the server fails (late, refused, half an answer, too many requests, unwell, a page of something in between), a thought that is printed meanwhile is kept and reaches it once, in Safari's engine too. (`tests/e2e/stand-ins.spec.ts`)
- [x] A thought written offline is in IndexedDB before its movement has ended, survives killing the app (e2e: offline, write, close the context, reopen, still there), and reaches the server exactly once when online (db count). (`tests/e2e/sync.spec.ts` "a thought written with no signal"; `tests/unit/local.test.ts`)
- [x] 1,000 thoughts written offline across two devices, then both online: both devices and the server hold exactly the 2,000 thoughts, in the same order (e2e with two contexts). (`tests/e2e/sync.spec.ts` "thoughts written with no signal on two devices": 1,000 each in Chromium desktop, 100 each in the other browsers; `tests/unit/local.test.ts` does the thousand always)
- [x] Replaying any outbox operation twice changes nothing the second time (db test per operation). (`tests/db/sync.test.ts`)
- [x] Concurrent edits on two offline devices: both versions survive (one current, one revision) and the thought says so (e2e). (`tests/unit/local.test.ts` "a thought with an operation waiting"; `tests/db/sync.test.ts`; on the page: `tests/e2e/paper.spec.ts` "edited on two devices at once")
- [x] A refused operation is kept with its reason and is never dropped (unit + e2e). (`tests/unit/local.test.ts`; `tests/e2e/paper.spec.ts` "what the server will not take")
- [x] First sync of the 200,000-thought seed: today's page renders within the time-to-first-page budget while the rest streams (performance test, spec 17). (`tests/perf/sync.spec.ts`)
- [x] Local store upgrades from every earlier schema version keep every thought and outbox entry (unit tests with fixture databases). (`tests/unit/local.test.ts` "a store of every earlier version"; it runs over each version there has been)
- [x] Two tabs: one outbox, no duplicate sends (e2e). (`tests/e2e/sync.spec.ts` "two windows share one outbox")
