// The on-device store: IndexedDB schema, the outbox and the sync engine (spec 06).
export {
  SAME_PLACE_M,
  Store,
  uuidv7,
  type Correction,
  type Initial,
  type NewThought,
} from "./store.ts";
export { bringIn, type Incoming } from "./bring.ts";
export { backoffMs, Sync, type SyncOptions } from "./sync.ts";
export { Wire, type Asked, type WireState } from "./wire.ts";
export { SearchKeeper, searchRow } from "./search.ts";
export { DB_NAME, DB_VERSION, STORES, upgrade, UPGRADES } from "./schema.ts";
export { openDatabase, request, transact } from "./idb.ts";
export {
  DEFAULT_SETTINGS,
  TransportError,
  type PlaceRow,
  type PromptRow,
  type Settings,
  type Where,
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
  mortal,
  supabaseTransport,
  type Access,
  type GetAccess,
} from "./supabase.ts";
