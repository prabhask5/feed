// The shape of the local store, version by version. An upgrade is never edited once it has
// shipped: a change is a new entry at the end. A test opens a store at every earlier version
// and upgrades it, with thoughts and unsent operations in it.

export const DB_NAME = "feed";

export const STORES = {
  thoughts: "thoughts",
  sketches: "sketches",
  places: "places",
  prompts: "prompts",
  settings: "settings",
  outbox: "outbox",
  dead: "dead",
  held: "held",
  meta: "meta",
  search: "search",
} as const;

type Upgrade = (db: IDBDatabase, tx: IDBTransaction) => void;

/** `UPGRADES[n]` takes a store from version n to version n + 1. */
export const UPGRADES: readonly Upgrade[] = [
  (db) => {
    const thoughts = db.createObjectStore(STORES.thoughts, { keyPath: "id" });
    for (const index of ["written_at", "local_date", "place_id", "reply_to", "deleted_at"]) {
      thoughts.createIndex(index, index);
    }
    for (const mirror of [STORES.sketches, STORES.places, STORES.prompts])
      db.createObjectStore(mirror, { keyPath: "id" });
    db.createObjectStore(STORES.settings, { keyPath: "key" });
    // Operations waiting to be sent, and those the server refused, in the order they were made.
    for (const queue of [STORES.outbox, STORES.dead]) {
      db.createObjectStore(queue, { keyPath: "n", autoIncrement: true }).createIndex(
        "target",
        "target",
      );
    }
    // The server's newer version of a thought that has an operation waiting.
    db.createObjectStore(STORES.held, { keyPath: "id" });
    db.createObjectStore(STORES.meta);
    db.createObjectStore(STORES.search);
  },
];

export const DB_VERSION = UPGRADES.length;

export function upgrade(db: IDBDatabase, tx: IDBTransaction, from: number, to = DB_VERSION): void {
  for (let version = from; version < to; version++) (UPGRADES[version] as Upgrade)(db, tx);
}
