// The on-device store (spec 06): the first home of every thought. A write goes into the
// thought's row and into the outbox in one transaction, and is saved when that transaction
// commits, with or without a network.
import { tagsOf } from "@feed/shared/tags";
import { localDate } from "@feed/shared/time";
import { openDatabase, request, type Stores, transact, walk } from "./idb.ts";
import { DB_NAME, DB_VERSION, STORES, upgrade } from "./schema.ts";
import type {
  DeadLetter,
  Op,
  OpResult,
  OutboxEntry,
  PullPage,
  SyncStatus,
  ThoughtChanges,
  ThoughtRow,
} from "./types.ts";

const S = STORES;
const WRITE = [S.thoughts, S.outbox];

/** A UUIDv7: 48 bits of the moment, then random. Made on the device, so a thought has its id before it has a server. */
export function uuidv7(moment = Date.now()): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 5, rest = moment; i >= 0; i--, rest = Math.floor(rest / 256)) bytes[i] = rest % 256;
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const iso = (value: string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

/** A thought as the server sent it, with its moments written the way the device sorts them. */
function fromServer(row: ThoughtRow): ThoughtRow {
  return {
    ...row,
    written_at: iso(row.written_at) as string,
    created_at: iso(row.created_at) as string,
    updated_at: iso(row.updated_at) as string,
    deleted_at: iso(row.deleted_at),
    seq: Number(row.seq),
  };
}

export interface NewThought {
  body: string;
  tz: string;
  /** Epoch milliseconds. Left out: now. */
  writtenAt?: number;
  lat?: number | null;
  lng?: number | null;
  accuracy_m?: number | null;
  place_id?: string | null;
  sketch_id?: string | null;
  reply_to?: string | null;
  prompt_id?: string | null;
  source?: string;
}

type Listener = (ids: string[] | null) => void;

export class Store {
  private listeners = new Set<Listener>();
  private channel: BroadcastChannel | null;

  readonly db: IDBDatabase;

  private constructor(db: IDBDatabase, name: string) {
    this.db = db;
    // Other tabs, and the sync worker, say when they have changed something.
    this.channel =
      typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(`${name}-store`);
    this.channel?.addEventListener("message", (event: MessageEvent<string[] | null>) =>
      this.emit(event.data, false),
    );
  }

  static async open(options: { name?: string; factory?: IDBFactory } = {}): Promise<Store> {
    const name = options.name ?? DB_NAME;
    return new Store(await openDatabase(name, DB_VERSION, upgrade, options.factory), name);
  }

  close(): void {
    this.channel?.close();
    this.db.close();
  }

  /** Calls back when thoughts change, here or in another tab: with their ids, or null for "many". */
  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(ids: string[] | null, tell = true): void {
    for (const listener of this.listeners) listener(ids);
    if (tell) this.channel?.postMessage(ids);
  }

  // ── writing ──────────────────────────────────────────────────────────────
  private async write<T>(
    work: (stores: Stores, queue: (op: Op, target: string) => void) => Promise<T>,
    ids: string[],
  ): Promise<T> {
    const result = await transact(this.db, WRITE, "readwrite", (stores) =>
      work(stores, (op, target) => {
        const entry: Omit<OutboxEntry, "n"> = { op, target, at: new Date().toISOString() };
        (stores[S.outbox] as IDBObjectStore).add(entry);
      }),
    );
    this.emit(ids);
    return result;
  }

  /** Saves a new thought. Resolves when it is on the device for good. */
  async createThought(input: NewThought): Promise<ThoughtRow> {
    const moment = input.writtenAt ?? Date.now();
    const now = new Date().toISOString();
    const row: ThoughtRow = {
      id: uuidv7(moment),
      body: input.body,
      sketch_id: input.sketch_id ?? null,
      written_at: new Date(moment).toISOString(),
      tz: input.tz,
      local_date: localDate(moment, input.tz),
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      accuracy_m: input.accuracy_m ?? null,
      place_id: input.place_id ?? null,
      weather: null,
      reply_to: input.reply_to ?? null,
      prompt_id: input.prompt_id ?? null,
      map_x: null,
      map_y: null,
      pinned: false,
      source: input.source ?? "app",
      revision: 1,
      tags: tagsOf(input.body),
      created_at: now,
      updated_at: now,
      deleted_at: null,
      edit_conflict: false,
      seq: 0,
    };
    const {
      id,
      body,
      sketch_id,
      written_at,
      tz,
      lat,
      lng,
      accuracy_m,
      place_id,
      reply_to,
      prompt_id,
      source,
    } = row;
    await this.write(
      async (stores, queue) => {
        (stores[S.thoughts] as IDBObjectStore).add(row);
        queue(
          {
            op_id: uuidv7(),
            kind: "thought.create",
            thought: {
              id,
              body,
              sketch_id,
              written_at,
              tz,
              lat,
              lng,
              accuracy_m,
              place_id,
              reply_to,
              prompt_id,
              source,
            },
          },
          id,
        );
      },
      [id],
    );
    return row;
  }

  private change(
    id: string,
    next: (row: ThoughtRow) => ThoughtRow,
    op: (row: ThoughtRow) => Omit<Op, "op_id">,
  ): Promise<ThoughtRow> {
    return this.write(
      async (stores, queue) => {
        const thoughts = stores[S.thoughts] as IDBObjectStore;
        const row = (await request(thoughts.get(id))) as ThoughtRow | undefined;
        if (!row) throw new Error("There is no such thought on this device.");
        const changed = { ...next(row), updated_at: new Date().toISOString() };
        thoughts.put(changed);
        queue({ op_id: uuidv7(), ...op(row) } as Op, id);
        return changed;
      },
      [id],
    );
  }

  /** Changes a thought. The edit says which version it was made on, so the server keeps every version. */
  editThought(id: string, changes: ThoughtChanges): Promise<ThoughtRow> {
    return this.change(
      id,
      (row) => {
        const next = { ...row, ...changes };
        return {
          ...next,
          written_at: iso(next.written_at) as string,
          local_date: localDate(Date.parse(next.written_at), next.tz),
          tags: tagsOf(next.body),
          // The device counts on, as the server will: a second edit is made on the first.
          revision: row.revision + 1,
        };
      },
      (row) => ({ kind: "thought.edit", id, base_revision: row.revision, changes }),
    );
  }

  deleteThought(id: string): Promise<ThoughtRow> {
    return this.change(
      id,
      (row) => ({ ...row, deleted_at: row.deleted_at ?? new Date().toISOString() }),
      () => ({ kind: "thought.delete", id }),
    );
  }

  restoreThought(id: string): Promise<ThoughtRow> {
    return this.change(
      id,
      (row) => ({ ...row, deleted_at: null }),
      () => ({ kind: "thought.restore", id }),
    );
  }

  pinThought(id: string, pinned: boolean): Promise<ThoughtRow> {
    return this.change(
      id,
      (row) => ({ ...row, pinned }),
      () => ({ kind: "thought.pin", id, pinned }),
    );
  }

  // ── reading ──────────────────────────────────────────────────────────────
  get(id: string): Promise<ThoughtRow | undefined> {
    return transact(
      this.db,
      [S.thoughts],
      "readonly",
      (stores) =>
        request((stores[S.thoughts] as IDBObjectStore).get(id)) as Promise<ThoughtRow | undefined>,
    );
  }

  /** The newest thoughts that are not in the trash, newest first: up to `limit`, written before `before`. */
  latest(limit: number, before?: string): Promise<ThoughtRow[]> {
    return transact(this.db, [S.thoughts], "readonly", async (stores) => {
      const found: ThoughtRow[] = [];
      const range = before ? IDBKeyRange.upperBound(before, true) : null;
      await walk(
        (stores[S.thoughts] as IDBObjectStore).index("written_at"),
        range,
        "prev",
        (value) => {
          const row = value as ThoughtRow;
          if (!row.deleted_at) found.push(row);
          return found.length < limit;
        },
      );
      return found;
    });
  }

  /** Every thought on the device, the trash included, in the order they were written. */
  all(): Promise<ThoughtRow[]> {
    return transact(
      this.db,
      [S.thoughts],
      "readonly",
      (stores) =>
        request((stores[S.thoughts] as IDBObjectStore).index("written_at").getAll()) as Promise<
          ThoughtRow[]
        >,
    );
  }

  count(): Promise<number> {
    return transact(this.db, [S.thoughts], "readonly", (stores) =>
      request((stores[S.thoughts] as IDBObjectStore).count()),
    );
  }

  async status(): Promise<SyncStatus> {
    return transact(this.db, [S.outbox, S.dead, S.meta], "readonly", async (stores) => {
      const meta = stores[S.meta] as IDBObjectStore;
      const unsent = await request((stores[S.outbox] as IDBObjectStore).count());
      return {
        unsent,
        refused: await request((stores[S.dead] as IDBObjectStore).count()),
        unpacking: ((await request(meta.get("initial"))) as Initial | undefined)?.done !== true,
        signedOut: unsent > 0 && (await request(meta.get("signed-out"))) === true,
      };
    });
  }

  deadLetters(): Promise<DeadLetter[]> {
    return transact(
      this.db,
      [S.dead],
      "readonly",
      (stores) => request((stores[S.dead] as IDBObjectStore).getAll()) as Promise<DeadLetter[]>,
    );
  }

  /** Puts a refused operation back in the outbox, changed or not, to be sent again. */
  async retryDeadLetter(n: number, op?: Op): Promise<void> {
    const target = await transact(this.db, [S.dead, S.outbox], "readwrite", async (stores) => {
      const dead = stores[S.dead] as IDBObjectStore;
      const letter = (await request(dead.get(n))) as DeadLetter | undefined;
      if (!letter) return null;
      dead.delete(n);
      // A new name: the server never applied the old one, and must not take this for it.
      (stores[S.outbox] as IDBObjectStore).add({
        op: { ...(op ?? letter.op), op_id: uuidv7() },
        target: letter.target,
        at: letter.at,
      });
      return letter.target;
    });
    if (target) this.emit([target]);
  }

  // ── what the sync engine does ────────────────────────────────────────────
  /** The oldest operations waiting to be sent. */
  outbox(limit: number): Promise<OutboxEntry[]> {
    return transact(
      this.db,
      [S.outbox],
      "readonly",
      (stores) =>
        request((stores[S.outbox] as IDBObjectStore).getAll(null, limit)) as Promise<OutboxEntry[]>,
    );
  }

  /**
   * Takes sent operations out of the outbox as the server answered them: applied or replayed
   * ones are done, refused ones go to the dead letters with the reason. Nothing is dropped.
   */
  async settle(entries: OutboxEntry[], results: OpResult[]): Promise<void> {
    const by = new Map(results.map((result) => [result.op_id, result]));
    const touched = await transact(
      this.db,
      [S.outbox, S.dead, S.held, S.thoughts, S.meta],
      "readwrite",
      async (stores) => {
        const outbox = stores[S.outbox] as IDBObjectStore;
        const held = stores[S.held] as IDBObjectStore;
        const ids = new Set<string>();
        for (const entry of entries) {
          const result = by.get(entry.op.op_id);
          if (!result) continue; // Not answered: it stays, and is sent again.
          outbox.delete(entry.n);
          if (result.status === "refused") {
            const letter: Omit<DeadLetter, "n"> = {
              op: entry.op,
              target: entry.target,
              at: entry.at,
              code: result.code ?? "",
              message: result.message ?? "",
              refused_at: new Date().toISOString(),
            };
            (stores[S.dead] as IDBObjectStore).add(letter);
          }
          // With nothing more waiting for this thought, the server's own version may come in.
          if ((await request(outbox.index("target").count(entry.target))) === 0) {
            const waiting = (await request(held.get(entry.target))) as ThoughtRow | undefined;
            if (waiting) {
              held.delete(entry.target);
              // After a refusal the device's version is not the server's, and never will be by itself.
              if (result.status === "refused" && entry.op.kind !== "thought.create") {
                (stores[S.thoughts] as IDBObjectStore).put(waiting);
                ids.add(entry.target);
              }
            }
          }
        }
        (stores[S.meta] as IDBObjectStore).put(false, "signed-out");
        return [...ids];
      },
    );
    this.emit(touched.length ? touched : []);
  }

  async setSignedOut(value: boolean): Promise<void> {
    await transact(
      this.db,
      [S.meta],
      "readwrite",
      (stores) => void (stores[S.meta] as IDBObjectStore).put(value, "signed-out"),
    );
    this.emit([]);
  }

  cursor(): Promise<{ seq: number; initial: Initial }> {
    return transact(this.db, [S.meta], "readonly", async (stores) => {
      const meta = stores[S.meta] as IDBObjectStore;
      return {
        seq: ((await request(meta.get("seq"))) as number | undefined) ?? 0,
        initial: ((await request(meta.get("initial"))) as Initial | undefined) ?? {
          done: false,
          before: null,
          seq: null,
        },
      };
    });
  }

  /**
   * Writes a page of a pull and moves the cursor, in one transaction: a page is on the device
   * whole, with its cursor, or not at all. A thought with an operation waiting keeps the
   * device's version; the server's is held until the operation has been answered.
   */
  async ingest(page: PullPage, cursor: { seq?: number; initial?: Initial }): Promise<void> {
    const names = [
      S.thoughts,
      S.sketches,
      S.places,
      S.prompts,
      S.settings,
      S.outbox,
      S.held,
      S.meta,
    ];
    const changed = await transact(this.db, names, "readwrite", async (stores) => {
      const thoughts = stores[S.thoughts] as IDBObjectStore;
      const pending = (stores[S.outbox] as IDBObjectStore).index("target");
      let count = 0;
      for (const sent of page.thoughts ?? []) {
        const row = fromServer(sent);
        if ((await request(pending.count(row.id))) > 0) (stores[S.held] as IDBObjectStore).put(row);
        else {
          thoughts.put(row);
          count++;
        }
      }
      for (const gone of page.tombstones ?? []) {
        const store = gone.table.replace(/^fd_/, "");
        if (store in stores && store !== S.outbox) {
          (stores[store] as IDBObjectStore).delete(gone.id);
          count++;
        }
      }
      for (const mirror of [S.sketches, S.places, S.prompts] as const) {
        for (const row of page[mirror] ?? []) (stores[mirror] as IDBObjectStore).put(row);
      }
      for (const row of page.settings ?? [])
        (stores[S.settings] as IDBObjectStore).put({ ...row, key: "settings" });
      const meta = stores[S.meta] as IDBObjectStore;
      if (cursor.seq !== undefined) meta.put(cursor.seq, "seq");
      if (cursor.initial) meta.put(cursor.initial, "initial");
      return count;
    });
    if (changed > 0 || cursor.initial?.done) this.emit(null);
  }

  /** Empties the device: at sign-out, once nothing is left to send or the owner has said to go on. */
  static async destroy(name = DB_NAME, factory: IDBFactory = indexedDB): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const req = factory.deleteDatabase(name);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  }
}

/** Where a first sync has got to. */
export interface Initial {
  done: boolean;
  /** The oldest thought brought so far: the next page is before it. */
  before: { written_at: string; id: string } | null;
  /** The server's seq when the first page was read; the pull by seq starts from here. */
  seq: number | null;
}
