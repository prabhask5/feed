// IndexedDB as promises, and no more than that. A transaction is a function that is given
// the stores; it may await requests on them and nothing else (waiting on anything else lets
// the transaction close), and the promise settles when the transaction has committed.

export function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function openDatabase(
  name: string,
  version: number,
  upgrade: (db: IDBDatabase, tx: IDBTransaction, from: number) => void,
  factory: IDBFactory = indexedDB,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(name, version);
    req.onupgradeneeded = (event) =>
      upgrade(req.result, req.transaction as IDBTransaction, event.oldVersion);
    req.onsuccess = () => {
      // Another tab with a newer edition wants to upgrade: let go, so that it can.
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () =>
      reject(
        new Error("The local store is open in an older edition of Feed. Close its other windows."),
      );
  });
}

export type Stores = Record<string, IDBObjectStore>;

const letGo = new WeakSet<IDBDatabase>();
/** Closes a database for good: what is asked of it after that is not answered. */
export function release(db: IDBDatabase): void {
  letGo.add(db);
  db.close();
}

/** Runs `work` in one transaction. Resolves, with what `work` returned, once it has committed. */
export function transact<T>(
  db: IDBDatabase,
  names: string[],
  mode: IDBTransactionMode,
  work: (stores: Stores, tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  return new Promise((resolve, reject) => {
    // Whoever still asks one that was let go of is on a page that is being left: nobody hears.
    if (letGo.has(db)) return;
    const tx = db.transaction(names, mode);
    const stores = Object.fromEntries(names.map((name) => [name, tx.objectStore(name)]));
    let result: T;
    let failure: unknown;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(failure ?? tx.error);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error("The transaction was aborted."));
    Promise.resolve()
      .then(() => work(stores, tx))
      .then(
        (value) => {
          result = value;
        },
        (error: unknown) => {
          failure = error;
          try {
            tx.abort();
          } catch {
            // Already over.
          }
        },
      );
  });
}

/** Walks a store or index with a cursor until `visit` returns false. */
export function walk(
  source: IDBObjectStore | IDBIndex,
  range: IDBKeyRange | null,
  direction: IDBCursorDirection,
  visit: (value: unknown, cursor: IDBCursorWithValue) => boolean | void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = source.openCursor(range, direction);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor || visit(cursor.value, cursor) === false) return resolve();
      cursor.continue();
    };
  });
}
