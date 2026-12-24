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
  revisions: "revisions",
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
  // 2: a page's thoughts in order, without the trash, so that the feed can read the few it
  // is about to draw from a page of any length. Every thought is given its `page`.
  (_db, tx) => {
    const thoughts = tx.objectStore(STORES.thoughts);
    thoughts.createIndex("page_at", ["page", "written_at"]);
    const walk = thoughts.openCursor();
    walk.onsuccess = () => {
      const cursor = walk.result;
      if (!cursor) return;
      const row = cursor.value as { local_date: string; deleted_at: string | null; page?: string };
      if (!row.deleted_at) {
        row.page = row.local_date;
        cursor.update(row);
      }
      cursor.continue();
    };
  },
  // 3: the earlier versions of thoughts, kept once they have been fetched to be looked at.
  (db) => {
    db.createObjectStore("revisions", { keyPath: ["thought_id", "revision"] }).createIndex(
      "thought_id",
      "thought_id",
    );
  },
  // 4: when each thought was last written on this device, so that what is made from the
  // thoughts (the search index) can ask for those that have changed since it last looked.
  // Thoughts from before this have no such moment; whoever asks reads them all once.
  (_db, tx) => {
    tx.objectStore(STORES.thoughts).createIndex("changed", "changed");
  },
  // 5: what the almanac and the list of pinned thoughts kept, which nothing reads any more.
  (_db, tx) => {
    tx.objectStore(STORES.search).delete(IDBKeyRange.bound("almanac", "almanac\uffff"));
    tx.objectStore(STORES.meta).delete("pinned");
  },
];

export const DB_VERSION = UPGRADES.length;

export function upgrade(db: IDBDatabase, tx: IDBTransaction, from: number, to = DB_VERSION): void {
  for (let version = from; version < to; version++) (UPGRADES[version] as Upgrade)(db, tx);
}
