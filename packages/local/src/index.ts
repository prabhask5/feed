// The on-device store: IndexedDB schema, the outbox and the sync engine (spec 06).
export { Store, uuidv7, type Initial, type NewThought } from "./store.ts";
export { backoffMs, Sync, type SyncOptions } from "./sync.ts";
export { DB_NAME, DB_VERSION, STORES, upgrade, UPGRADES } from "./schema.ts";
export { openDatabase, request, transact } from "./idb.ts";
export {
  TransportError,
  type DeadLetter,
  type Op,
  type OpResult,
  type OutboxEntry,
  type PullPage,
  type Revision,
  type SketchRow,
  type SyncStatus,
  type ThoughtChanges,
  type ThoughtRow,
  type Transport,
} from "./types.ts";
export {
  listen,
  QUIET_PULL_MS,
  supabaseTransport,
  type Access,
  type GetAccess,
} from "./supabase.ts";
