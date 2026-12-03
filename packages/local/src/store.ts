// The on-device store (spec 06): the first home of every thought. A write goes into the
// thought's row and into the outbox in one transaction, and is saved when that transaction
// commits, with or without a network.
import { distanceKm } from "@feed/shared/geo";
import { tagsOf } from "@feed/shared/tags";
import { localDate } from "@feed/shared/time";
import { openDatabase, request, type Stores, transact, walk } from "./idb.ts";
import { DB_NAME, DB_VERSION, STORES, upgrade } from "./schema.ts";
import { DEFAULT_SETTINGS } from "./types.ts";
import type {
  PromptRow,
  PlaceRow,
  Settings,
  Where,
  DeadLetter,
  Revision,
  Op,
  OpResult,
  OutboxEntry,
  PullPage,
  SyncStatus,
  ThoughtChanges,
  ThoughtRow,
  SketchRow,
} from "./types.ts";

export const S = STORES;
const WRITE = [S.thoughts, S.outbox, S.meta, S.sketches, S.places, S.settings, S.prompts];

/** Thoughts written within this many metres of a place are written at that place (spec 10). */
/** How much of fetched drawings a device keeps: 200 MB of strokes (spec 06). */
export const KEPT_SKETCH_BYTES = 200_000_000;
export const SAME_PLACE_M = 150;
/** The owner's places within this many metres are offered on the composer's chip (spec 10). */
export const NEARBY_M = 1000;
/** Coordinates are kept to five decimal places: about a metre. */
export const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/**
 * The place a fix is at: one the device knows within 150 m, the nearest if there are several,
 * or a new one, made here and queued to be sent before whatever is written there.
 */
async function placeAt(
  stores: Stores,
  queue: (op: Op, target: string) => void,
  where: Where,
  target: string,
): Promise<string> {
  const places = stores[S.places] as IDBObjectStore;
  // The owner's choice, if the device still has it.
  if (where.place_id && (await request(places.get(where.place_id)))) return where.place_id;
  let [nearest, metres] = [undefined as PlaceRow | undefined, SAME_PLACE_M];
  for (const place of (await request(places.getAll())) as PlaceRow[]) {
    if (place.lat === null || place.lng === null) continue;
    const away = distanceKm(where.lat, where.lng, place.lat, place.lng) * 1000;
    if (away <= metres) [nearest, metres] = [place, away];
  }
  if (nearest) return nearest.id;
  const place: PlaceRow = {
    id: uuidv7(),
    name: where.name,
    lat: round5(where.lat),
    lng: round5(where.lng),
    source: "device",
  };
  places.add(place);
  queue({ op_id: uuidv7(), kind: "place.create", place }, target);
  return place.id;
}

/** A UUIDv7: 48 bits of the moment, then random. Made on the device, so a thought has its id before it has a server. */
export function uuidv7(moment = Date.now()): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 5, rest = moment; i >= 0; i--, rest = Math.floor(rest / 256)) bytes[i] = rest % 256;
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Newest first; thoughts of the same moment by id, so that every device agrees. */
const newestFirst = (a: ThoughtRow, b: ThoughtRow) =>
  a.written_at === b.written_at ? (a.id < b.id ? 1 : -1) : a.written_at < b.written_at ? 1 : -1;

/** Keeps the list of pinned thoughts in step with a row that was just written. Booleans are not keys, so there is no index of them. */
export async function notePinned(
  meta: IDBObjectStore,
  changes: { id: string; pinned: boolean }[],
): Promise<void> {
  if (changes.length === 0) return;
  const before = ((await request(meta.get("pinned"))) as string[] | undefined) ?? [];
  const now = new Set(before);
  for (const { id, pinned } of changes) {
    if (pinned) now.add(id);
    else now.delete(id);
  }
  if (now.size !== before.length || before.some((id) => !now.has(id))) meta.put([...now], "pinned");
}

const iso = (value: string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

/** Gives a thought its `page`: where it is in the feed, unless it is in the trash. */
export function paged(row: ThoughtRow, stamped = true): ThoughtRow {
  if (row.deleted_at) delete row.page;
  else row.page = row.local_date;
  if (stamped) row.changed = stamp();
  return row;
}

let lastStamp = 0;
/**
 * A number for a row that is being written: greater than any given before here. It starts
 * from the clock (in microseconds), so that the tabs and workers of one device agree, and
 * never goes back when the clock does.
 */
function stamp(): number {
  lastStamp = Math.max(lastStamp + 1, Date.now() * 1000);
  return lastStamp;
}

/** Every thought of the pages from `from` to `to`, as a range of the `page_at` index. */
const pages = (from: string, to: string) => IDBKeyRange.bound([from, ""], [to, "\uffff"]);

/** A thought as the server sent it, with its moments written the way the device sorts them. */
function fromServer(row: ThoughtRow, stamped: boolean): ThoughtRow {
  return paged(
    {
      ...row,
      written_at: iso(row.written_at) as string,
      created_at: iso(row.created_at) as string,
      updated_at: iso(row.updated_at) as string,
      deleted_at: iso(row.deleted_at),
      seq: Number(row.seq),
    },
    stamped,
  );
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
  /** Where it is being written, when the device knows: the thought is given that place. */
  where?: Where;
  /** A drawing made with the thought: its strokes, encoded, and the shape of its sheet. */
  sketch?: Omit<SketchRow, "id"> & { data: string };
  reply_to?: string | null;
  prompt_id?: string | null;
  source?: string;
}

type Listener = (ids: string[] | null) => void;

export class Store {
  private listeners = new Set<Listener>();
  private placeListeners = new Set<() => void>();
  private emptyAtFirstSync: boolean | undefined;
  private channel: BroadcastChannel | null;

  readonly db: IDBDatabase;

  private constructor(db: IDBDatabase, name: string) {
    this.db = db;
    // Other tabs, and the sync worker, say when they have changed something.
    this.channel =
      typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(`${name}-store`);
    this.channel?.addEventListener(
      "message",
      (event: MessageEvent<string[] | null | { places: true }>) => {
        const said = event.data;
        if (said && !Array.isArray(said)) this.emitPlaces(false);
        else this.emit(said, false);
      },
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

  /**
   * Calls back when a place is renamed or forgotten, here or in another tab: thoughts written
   * there read differently, though none of them has changed.
   */
  onPlaces(listener: () => void): () => void {
    this.placeListeners.add(listener);
    return () => this.placeListeners.delete(listener);
  }

  /** (For this package's own modules.) */
  emitPlaces(tell = true): void {
    for (const listener of this.placeListeners) listener();
    if (tell) this.channel?.postMessage({ places: true });
  }

  /** (For this package's own modules.) */
  emit(ids: string[] | null, tell = true): void {
    for (const listener of this.listeners) listener(ids);
    if (tell) this.channel?.postMessage(ids);
  }

  // ── writing ──────────────────────────────────────────────────────────────
  /** One writing transaction, with its outbox. (For this package's own modules.) */
  async write<T>(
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

  /**
   * Saves a new thought. Resolves when it is on the device for good. `fromDraft`: it is what
   * was in the composer, so the draft goes in the same breath: a thought is never both.
   */
  async createThought(
    input: NewThought,
    options: { fromDraft?: boolean } = {},
  ): Promise<ThoughtRow> {
    const moment = input.writtenAt ?? Date.now();
    const now = new Date().toISOString();
    const drawn: (SketchRow & { data: string }) | undefined = input.sketch && {
      id: uuidv7(moment),
      ...input.sketch,
    };
    const row: ThoughtRow = {
      id: uuidv7(moment),
      body: input.body,
      sketch_id: drawn?.id ?? input.sketch_id ?? null,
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
    paged(row);
    const id = row.id;
    await this.write(
      async (stores, queue) => {
        // The drawing first, on the device and on its way: the thought points at it.
        if (drawn) {
          (stores[S.sketches] as IDBObjectStore).put(drawn);
          queue({ op_id: uuidv7(), kind: "sketch.create", sketch: drawn }, row.id);
        }
        // The place before the thought, for the same reason.
        if (input.where) {
          row.place_id = await placeAt(stores, queue, input.where, id);
          row.lat = round5(input.where.lat);
          row.lng = round5(input.where.lng);
          row.accuracy_m = input.where.accuracy_m ?? null;
        }
        (stores[S.thoughts] as IDBObjectStore).add(row);
        if (options.fromDraft) (stores[S.meta] as IDBObjectStore).delete("draft");
        const { body, sketch_id, written_at, tz, lat, lng, accuracy_m, place_id } = row;
        const { reply_to, prompt_id, source } = row;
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
    let moved = false;
    return this.write(
      async (stores, queue) => {
        const thoughts = stores[S.thoughts] as IDBObjectStore;
        const row = (await request(thoughts.get(id))) as ThoughtRow | undefined;
        if (!row) throw new Error("There is no such thought on this device.");
        const changed = paged({ ...next(row), updated_at: new Date().toISOString() });
        thoughts.put(changed);
        moved = changed.local_date !== row.local_date;
        if (changed.pinned !== row.pinned)
          await notePinned(stores[S.meta] as IDBObjectStore, [changed]);
        queue({ op_id: uuidv7(), ...op(row) } as Op, id);
        return changed;
      },
      [id],
    ).then((row) => {
      // A thought that changed pages changed two pages: whoever counts them counts again.
      if (moved) this.emit(null);
      return row;
    });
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

  /**
   * Completes a thought's stamp with a fix that came just after it (spec 10). It is not an
   * edit. A thought that already says where it was written is left as it is.
   */
  async locateThought(id: string, where: Where): Promise<ThoughtRow | undefined> {
    return this.write(
      async (stores, queue) => {
        const thoughts = stores[S.thoughts] as IDBObjectStore;
        const row = (await request(thoughts.get(id))) as ThoughtRow | undefined;
        if (!row || row.lat !== null || row.lng !== null || row.place_id !== null) return row;
        const place_id = await placeAt(stores, queue, where, id);
        const located = {
          ...row,
          lat: round5(where.lat),
          lng: round5(where.lng),
          accuracy_m: where.accuracy_m ?? null,
          place_id,
        };
        thoughts.put(paged(located));
        const { lat, lng, accuracy_m } = located;
        queue({ op_id: uuidv7(), kind: "thought.locate", id, lat, lng, accuracy_m, place_id }, id);
        return located;
      },
      [id],
    );
  }

  /** Forgets a thought's coordinates. The name of its place stays on its stamp. */
  unlocateThought(id: string): Promise<ThoughtRow> {
    return this.change(
      id,
      (row) => ({ ...row, lat: null, lng: null, accuracy_m: null }),
      () => ({ kind: "thought.unlocate", id }),
    );
  }

  // ── places and settings ──────────────────────────────────────────────────
  places(): Promise<PlaceRow[]> {
    return transact(
      this.db,
      [S.places],
      "readonly",
      (stores) => request((stores[S.places] as IDBObjectStore).getAll()) as Promise<PlaceRow[]>,
    );
  }

  /** The owner's places near a spot that still say where they are, the nearest first. */
  async placesNear(lat: number, lng: number, metres = NEARBY_M): Promise<PlaceRow[]> {
    return (await this.places())
      .flatMap((place) => {
        if (place.lat === null || place.lng === null) return [];
        const away = distanceKm(lat, lng, place.lat, place.lng) * 1000;
        return away <= metres ? [{ place, away }] : [];
      })
      .sort((a, b) => a.away - b.away)
      .map(({ place }) => place);
  }

  /**
   * Moves a thought to another of the owner's places, by hand (spec 10). It takes the place
   * and the place's own position. For a thought that had a place it is an edit, and the
   * version before is kept; a thought that had none is simply given one, as a late fix is.
   */
  async placeThought(id: string, placeId: string): Promise<ThoughtRow> {
    const place = (await this.places()).find((each) => each.id === placeId);
    if (!place) throw new Error("There is no such place on this device.");
    const before = await this.get(id);
    if (before?.place_id === placeId) return before;
    // A thought's coordinates are kept to five places, whatever the place's own are.
    const changes = {
      place_id: placeId,
      lat: place.lat === null ? null : round5(place.lat),
      lng: place.lng === null ? null : round5(place.lng),
      accuracy_m: null,
    };
    return this.change(
      id,
      (row) => ({ ...row, ...changes, revision: row.revision + (row.place_id === null ? 0 : 1) }),
      (row) => ({ kind: "thought.edit", id, base_revision: row.revision, changes }),
    );
  }

  /** The owner's own word for a place: it is on every thought written there. */
  async renamePlace(id: string, name: string): Promise<void> {
    const word = name.trim();
    if (!word) throw new Error("A place needs a name.");
    await this.write(async (stores, queue) => {
      const places = stores[S.places] as IDBObjectStore;
      const place = (await request(places.get(id))) as PlaceRow | undefined;
      if (!place) throw new Error("There is no such place on this device.");
      places.put({ ...place, name: word, source: "owner" });
      queue({ op_id: uuidv7(), kind: "place.rename", id, name: word }, id);
    }, []);
    this.emitPlaces();
  }

  /** Forgets where a place is, and where each thought there was written. The name stays. */
  async clearPlace(id: string): Promise<void> {
    await this.write(async (stores, queue) => {
      const places = stores[S.places] as IDBObjectStore;
      const place = (await request(places.get(id))) as PlaceRow | undefined;
      if (!place) throw new Error("There is no such place on this device.");
      places.put({ ...place, lat: null, lng: null });
      const thoughts = stores[S.thoughts] as IDBObjectStore;
      for (const row of (await request(thoughts.index("place_id").getAll(id))) as ThoughtRow[]) {
        if (row.lat !== null || row.lng !== null)
          thoughts.put(paged({ ...row, lat: null, lng: null, accuracy_m: null }));
      }
      queue({ op_id: uuidv7(), kind: "place.clear", id }, id);
    }, []);
    this.emitPlaces();
  }

  /** Every card of the deck the device has: the built-in ones and the owner's own. */
  prompts(): Promise<PromptRow[]> {
    return transact(
      this.db,
      [S.prompts],
      "readonly",
      (stores) => request((stores[S.prompts] as IDBObjectStore).getAll()) as Promise<PromptRow[]>,
    );
  }

  /** Adds a card of the owner's own to the deck. */
  async createPrompt(text: string): Promise<PromptRow> {
    const words = text.trim();
    if (!words) throw new Error("A card needs some words.");
    const prompt: PromptRow = { id: uuidv7(), text: words.slice(0, 300), is_builtin: false };
    await this.write(async (stores, queue) => {
      (stores[S.prompts] as IDBObjectStore).put(prompt);
      queue(
        { op_id: uuidv7(), kind: "prompt.create", prompt: { id: prompt.id, text: prompt.text } },
        prompt.id,
      );
    }, []);
    return prompt;
  }

  /** Every earlier version of every thought that this device has kept. */
  allRevisions(): Promise<Revision[]> {
    return transact(
      this.db,
      [S.revisions],
      "readonly",
      (stores) => request((stores[S.revisions] as IDBObjectStore).getAll()) as Promise<Revision[]>,
    );
  }

  /** The settings as the device has them: the server's, or the defaults before a first sync. */
  settings(): Promise<Settings> {
    return transact(this.db, [S.settings], "readonly", async (stores) => {
      const kept = (await request((stores[S.settings] as IDBObjectStore).get("settings"))) as
        Record<string, unknown> | undefined;
      // Only what is a setting: the row as the server sends it has more on it.
      const settings: Record<string, unknown> = { ...DEFAULT_SETTINGS };
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (kept && kept[key] !== undefined) settings[key] = kept[key];
      }
      return settings as unknown as Settings;
    });
  }

  async setSettings(changes: Partial<Settings>): Promise<void> {
    await this.write(async (stores, queue) => {
      const settings = stores[S.settings] as IDBObjectStore;
      const now = (await request(settings.get("settings"))) as Partial<Settings> | undefined;
      settings.put({ ...DEFAULT_SETTINGS, ...now, ...changes, key: "settings" });
      queue({ op_id: uuidv7(), kind: "settings.set", changes }, "settings");
    }, []);
  }

  deleteThought(id: string): Promise<ThoughtRow> {
    return this.change(
      id,
      (row) => ({ ...row, deleted_at: row.deleted_at ?? new Date().toISOString() }),
      () => ({ kind: "thought.delete", id }),
    );
  }

  /**
   * Deletes a thought for good: off this device now, and off the server and every other
   * device when the operation has been sent. There is no way back from this one.
   */
  async purgeThought(id: string): Promise<void> {
    await this.write(
      async (stores, queue) => {
        (stores[S.thoughts] as IDBObjectStore).delete(id);
        await notePinned(stores[S.meta] as IDBObjectStore, [{ id, pinned: false }]);
        queue({ op_id: uuidv7(), kind: "thought.purge", id }, id);
      },
      [id],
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

  /** The thoughts of the pages from `from` to `to` (dates, inclusive) that are not in the trash, newest first. */
  between(from: string, to: string): Promise<ThoughtRow[]> {
    return transact(this.db, [S.thoughts], "readonly", async (stores) => {
      const index = (stores[S.thoughts] as IDBObjectStore).index("page_at");
      return ((await request(index.getAll(pages(from, to)))) as ThoughtRow[]).sort(newestFirst);
    });
  }

  /**
   * Some of one page's thoughts, newest first: `count` of them from the `from`th. A page is
   * read by the piece, so that one with thousands of thoughts costs no more than one with three.
   */
  slice(date: string, from: number, count: number): Promise<ThoughtRow[]> {
    return transact(this.db, [S.thoughts], "readonly", (stores) => {
      const index = (stores[S.thoughts] as IDBObjectStore).index("page_at");
      return new Promise<ThoughtRow[]>((resolve, reject) => {
        const found: ThoughtRow[] = [];
        let skipped = from === 0;
        // Backwards through the page: the newest first, and of one moment the later id first.
        const req = index.openCursor(pages(date, date), "prev");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return resolve(found);
          if (!skipped) {
            skipped = true;
            return cursor.advance(from);
          }
          found.push(cursor.value as ThoughtRow);
          if (found.length === count) return resolve(found);
          cursor.continue();
        };
      });
    });
  }

  /** The ids of one page's thoughts, newest first: which thoughts, and in what order, without reading them. */
  idsOf(date: string): Promise<string[]> {
    return transact(this.db, [S.thoughts], "readonly", async (stores) => {
      const index = (stores[S.thoughts] as IDBObjectStore).index("page_at");
      return ((await request(index.getAllKeys(pages(date, date)))) as string[]).reverse();
    });
  }

  /** Some thoughts by their ids; one that is not on the device is left out. */
  many(ids: string[]): Promise<ThoughtRow[]> {
    return transact(this.db, [S.thoughts], "readonly", async (stores) => {
      const thoughts = stores[S.thoughts] as IDBObjectStore;
      const rows = await Promise.all(
        ids.map((id) => request(thoughts.get(id)) as Promise<ThoughtRow | undefined>),
      );
      return rows.filter((row): row is ThoughtRow => row !== undefined);
    });
  }

  /**
   * The thoughts written on this device since `after` (a `changed` number), in the order
   * they were written, the trash included: at most `limit` of them.
   */
  changedSince(after: number, limit: number): Promise<ThoughtRow[]> {
    return transact(
      this.db,
      [S.thoughts],
      "readonly",
      (stores) =>
        request(
          (stores[S.thoughts] as IDBObjectStore)
            .index("changed")
            .getAll(IDBKeyRange.lowerBound(after, true), limit),
        ) as Promise<ThoughtRow[]>,
    );
  }

  /** The date of the oldest page that has a thought, or nothing when there are none. */
  firstDate(): Promise<string | undefined> {
    return transact(
      this.db,
      [S.thoughts],
      "readonly",
      (stores) =>
        new Promise<string | undefined>((resolve, reject) => {
          const walk = (stores[S.thoughts] as IDBObjectStore).index("page_at").openKeyCursor();
          walk.onerror = () => reject(walk.error);
          walk.onsuccess = () => resolve((walk.result?.key as [string, string] | undefined)?.[0]);
        }),
    );
  }

  /** The greatest `changed` number any thought here has; 0 when none has one. */
  lastChanged(): Promise<number> {
    return transact(
      this.db,
      [S.thoughts],
      "readonly",
      (stores) =>
        new Promise<number>((resolve, reject) => {
          const walk = (stores[S.thoughts] as IDBObjectStore)
            .index("changed")
            .openKeyCursor(null, "prev");
          walk.onerror = () => reject(walk.error);
          walk.onsuccess = () => resolve((walk.result?.key as number | undefined) ?? 0);
        }),
    );
  }

  /** Every thought that is not in the trash, a page of them at a time, oldest page first: `after` is the last one had. */
  livePage(after: ThoughtRow | undefined, limit: number): Promise<ThoughtRow[]> {
    const from = after
      ? IDBKeyRange.lowerBound([after.local_date, after.written_at], false)
      : undefined;
    return transact(this.db, [S.thoughts], "readonly", async (stores) => {
      const rows = (await request(
        (stores[S.thoughts] as IDBObjectStore).index("page_at").getAll(from, limit + 50),
      )) as ThoughtRow[];
      if (!after) return rows.slice(0, limit);
      // Thoughts of the same moment as the last one had may come again: begin after it.
      const at = rows.findIndex((row) => row.id === after.id);
      return rows.slice(at + 1, at + 1 + limit);
    });
  }

  /** How many thoughts are not in the trash, and (when asked) which. */
  liveCount(): Promise<number> {
    return transact(this.db, [S.thoughts], "readonly", (stores) =>
      request((stores[S.thoughts] as IDBObjectStore).index("page_at").count()),
    );
  }
  liveIds(): Promise<string[]> {
    return transact(
      this.db,
      [S.thoughts],
      "readonly",
      (stores) =>
        request((stores[S.thoughts] as IDBObjectStore).index("page_at").getAllKeys()) as Promise<
          string[]
        >,
    );
  }

  /** The thoughts that answer one thought, oldest first, the trash left out. */
  repliesTo(id: string): Promise<ThoughtRow[]> {
    return transact(this.db, [S.thoughts], "readonly", async (stores) =>
      (
        (await request(
          (stores[S.thoughts] as IDBObjectStore).index("reply_to").getAll(id),
        )) as ThoughtRow[]
      )
        .filter((row) => !row.deleted_at)
        .sort((a, b) => (a.written_at < b.written_at ? -1 : 1)),
    );
  }

  /** Every thought that answers another, the trash left out. */
  replies(): Promise<ThoughtRow[]> {
    return transact(this.db, [S.thoughts], "readonly", async (stores) =>
      (
        (await request(
          (stores[S.thoughts] as IDBObjectStore).index("reply_to").getAll(),
        )) as ThoughtRow[]
      ).filter((row) => !row.deleted_at),
    );
  }

  /** How many thoughts were written at each of the owner's places, the trash included. */
  placeCounts(): Promise<Map<string, number>> {
    return transact(this.db, [S.thoughts, S.places], "readonly", async (stores) => {
      const at = (stores[S.thoughts] as IDBObjectStore).index("place_id");
      const counts = new Map<string, number>();
      for (const place of (await request(
        (stores[S.places] as IDBObjectStore).getAll(),
      )) as PlaceRow[])
        counts.set(place.id, await request(at.count(place.id)));
      return counts;
    });
  }

  /** The thoughts written at a place. */
  atPlace(id: string): Promise<ThoughtRow[]> {
    return transact(
      this.db,
      [S.thoughts],
      "readonly",
      (stores) =>
        request((stores[S.thoughts] as IDBObjectStore).index("place_id").getAll(id)) as Promise<
          ThoughtRow[]
        >,
    );
  }

  // ── what is made from the thoughts and kept beside them (the search index) ──
  /** Everything kept under keys that begin with `prefix`, in the order of their keys. */
  kept<T>(prefix: string): Promise<T[]> {
    return transact(
      this.db,
      [S.search],
      "readonly",
      (stores) =>
        request(
          (stores[S.search] as IDBObjectStore).getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`)),
        ) as Promise<T[]>,
    );
  }

  /**
   * Keeps values under their keys, all or none. `clear`: everything kept before under keys
   * that begin with one of these goes first. (Several things are kept here, each under its
   * own beginnings; one being made afresh leaves the others alone.)
   */
  async keep(entries: Map<string, unknown>, clear: readonly string[] = []): Promise<void> {
    await transact(this.db, [S.search], "readwrite", async (stores) => {
      const search = stores[S.search] as IDBObjectStore;
      for (const prefix of clear) search.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
      for (const [key, value] of entries) search.put(value, key);
    });
  }

  /** The thoughts of one page, newest first. */
  day(date: string): Promise<ThoughtRow[]> {
    return this.between(date, date);
  }

  /**
   * How many thoughts each page has, the trash left out: every date that has any, with its
   * count. One step of a cursor per page, not per thought, so a lifetime is counted in a moment.
   */
  dayCounts(): Promise<Map<string, number>> {
    return transact(this.db, [S.thoughts], "readonly", async (stores) => {
      const thoughts = stores[S.thoughts] as IDBObjectStore;
      const index = thoughts.index("local_date");
      const dates: string[] = [];
      await new Promise<void>((resolve, reject) => {
        const req = index.openKeyCursor(null, "nextunique");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          if (!req.result) return resolve();
          dates.push(req.result.key as string);
          req.result.continue();
        };
      });
      const counts = new Map<string, number>();
      const live = thoughts.index("page_at");
      await Promise.all(
        dates.map(async (date) => {
          // A page with nothing but the trash on it is not a page of the feed.
          const n = await request(live.count(pages(date, date)));
          if (n > 0) counts.set(date, n);
        }),
      );
      return counts;
    });
  }

  /** The pinned thoughts that are not in the trash, newest first. */
  pinned(): Promise<ThoughtRow[]> {
    return transact(this.db, [S.thoughts, S.meta], "readonly", async (stores) => {
      const ids =
        ((await request((stores[S.meta] as IDBObjectStore).get("pinned"))) as
          string[] | undefined) ?? [];
      const rows = await Promise.all(
        ids.map(
          (id) =>
            request((stores[S.thoughts] as IDBObjectStore).get(id)) as Promise<
              ThoughtRow | undefined
            >,
        ),
      );
      return rows
        .filter((row): row is ThoughtRow => row !== undefined && row.pinned && !row.deleted_at)
        .sort(newestFirst);
    });
  }

  /** What was in the composer when the app was last open: a thought begun and not yet stamped. */
  draft(): Promise<string> {
    return transact(
      this.db,
      [S.meta],
      "readonly",
      async (stores) =>
        ((await request((stores[S.meta] as IDBObjectStore).get("draft"))) as string | undefined) ??
        "",
    );
  }

  /** Keeps the draft. It is the device's own: a half-written thought is not sent anywhere. */
  async saveDraft(text: string): Promise<void> {
    await transact(this.db, [S.meta], "readwrite", (stores) => {
      if (text) (stores[S.meta] as IDBObjectStore).put(text, "draft");
      else (stores[S.meta] as IDBObjectStore).delete("draft");
    });
  }

  /** A drawing, as far as the device has it: with its strokes, or only the shape of its sheet. */
  sketch(id: string): Promise<SketchRow | undefined> {
    return transact(
      this.db,
      [S.sketches],
      "readonly",
      (stores) =>
        request((stores[S.sketches] as IDBObjectStore).get(id)) as Promise<SketchRow | undefined>,
    );
  }

  /**
   * Keeps a drawing's strokes, as fetched from the server. A drawing never changes.
   * Fetched strokes are kept up to `room` bytes in all (spec 06): beyond that the ones
   * fetched longest ago are let go, and fetched again if they are looked at. A drawing made
   * on this device is not among them, and is never let go.
   */
  async saveSketch(sketch: SketchRow, room = KEPT_SKETCH_BYTES): Promise<void> {
    await transact(this.db, [S.sketches, S.meta], "readwrite", async (stores) => {
      const [sketches, meta] = [
        stores[S.sketches] as IDBObjectStore,
        stores[S.meta] as IDBObjectStore,
      ];
      sketches.put(sketch);
      if (!sketch.data) return;
      const kept = ((await request(meta.get("fetched-sketches"))) as
        { bytes: number; order: [id: string, bytes: number][] } | undefined) ?? {
        bytes: 0,
        order: [],
      };
      const order = kept.order.filter(([id]) => id !== sketch.id);
      order.push([sketch.id, sketch.data.length]);
      let bytes = order.reduce((sum, [, size]) => sum + size, 0);
      // The one just fetched is being looked at: it stays, whatever its size.
      while (bytes > room && order.length > 1) {
        const [id, size] = order.shift() as [string, number];
        const row = (await request(sketches.get(id))) as SketchRow | undefined;
        if (row) sketches.put({ id: row.id, aspect: row.aspect } satisfies SketchRow);
        bytes -= size;
      }
      meta.put({ bytes, order }, "fetched-sketches");
    });
  }

  /** What is in the trash, the last thrown away first. */
  trash(): Promise<ThoughtRow[]> {
    return transact(this.db, [S.thoughts], "readonly", async (stores) => {
      const rows = (await request(
        (stores[S.thoughts] as IDBObjectStore).index("deleted_at").getAll(),
      )) as ThoughtRow[];
      return rows.reverse();
    });
  }

  /** The earlier versions of a thought that this device has fetched, oldest first. */
  revisions(id: string): Promise<Revision[]> {
    return transact(
      this.db,
      [S.revisions],
      "readonly",
      (stores) =>
        request((stores[S.revisions] as IDBObjectStore).index("thought_id").getAll(id)) as Promise<
          Revision[]
        >,
    );
  }

  /** Keeps a thought's earlier versions, as fetched from the server. They never change. */
  async saveRevisions(revisions: Revision[]): Promise<void> {
    await transact(this.db, [S.revisions], "readwrite", (stores) => {
      for (const revision of revisions) (stores[S.revisions] as IDBObjectStore).put(revision);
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
                (stores[S.thoughts] as IDBObjectStore).put(paged(waiting));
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
    let renamed = false;
    const changed = await transact(this.db, names, "readwrite", async (stores) => {
      const thoughts = stores[S.thoughts] as IDBObjectStore;
      const pending = (stores[S.outbox] as IDBObjectStore).index("target");
      const ids: string[] = [];
      // A thought that is gone cannot be asked which page it was on: everything is counted again.
      let bulk = false;
      const pins: { id: string; pinned: boolean }[] = [];
      // Whether this device had no thoughts when its first sync began: asked once, at its first page.
      if (cursor.initial !== undefined && this.emptyAtFirstSync === undefined)
        this.emptyAtFirstSync = (await request(thoughts.count())) === 0;
      const wasEmpty = this.emptyAtFirstSync === true;
      for (const sent of page.thoughts ?? []) {
        // The pages of a first sync are not numbered as written: there are a lifetime of them,
        // and whoever keeps something made from the thoughts finds what it lacks by counting.
        // (A thought the device already had is numbered all the same: what was known of it
        // may be stale. On a device that had none when its first sync began, none is looked for.)
        const fresh =
          cursor.initial !== undefined &&
          (wasEmpty || (await request(thoughts.getKey(sent.id))) === undefined);
        const row = fromServer(sent, !fresh);
        if ((await request(pending.count(row.id))) > 0) (stores[S.held] as IDBObjectStore).put(row);
        else {
          thoughts.put(row);
          pins.push(row);
          ids.push(row.id);
        }
      }
      await notePinned(
        stores[S.meta] as IDBObjectStore,
        pins.filter((row) => row.pinned),
      );
      const unpinned = pins.filter((row) => !row.pinned);
      for (const gone of page.tombstones ?? []) {
        const store = gone.table.replace(/^fd_/, "");
        if (store in stores && store !== S.outbox) {
          (stores[store] as IDBObjectStore).delete(gone.id);
          bulk = true;
        }
      }
      for (const row of page.prompts ?? []) (stores[S.prompts] as IDBObjectStore).put(row);
      for (const row of page.places ?? []) {
        const places = stores[S.places] as IDBObjectStore;
        const have = (await request(places.get(row.id))) as PlaceRow | undefined;
        // A place renamed elsewhere: every thought written there reads differently.
        if (have && have.name !== row.name) renamed = true;
        places.put(row);
      }
      // A sketch comes without its strokes: the ones the device already has are kept.
      for (const row of page.sketches ?? []) {
        const sketches = stores[S.sketches] as IDBObjectStore;
        const have = (await request(sketches.get(row.id))) as SketchRow | undefined;
        sketches.put({ ...have, ...row });
      }
      for (const row of page.settings ?? [])
        (stores[S.settings] as IDBObjectStore).put({ ...row, key: "settings" });
      const meta = stores[S.meta] as IDBObjectStore;
      const listed = ((await request(meta.get("pinned"))) as string[] | undefined) ?? [];
      const gone = new Set([
        ...unpinned.map((row) => row.id),
        ...(page.tombstones ?? []).map((t) => t.id),
      ]);
      if (listed.some((id) => gone.has(id)))
        meta.put(
          listed.filter((id) => !gone.has(id)),
          "pinned",
        );
      if (cursor.seq !== undefined) meta.put(cursor.seq, "seq");
      if (cursor.initial) meta.put(cursor.initial, "initial");
      return bulk || ids.length > 200 ? null : ids;
    });
    if (renamed) this.emitPlaces();
    // A few thoughts are named; a page of a first sync is "many".
    if (changed === null || changed.length > 0) this.emit(changed);
    else if (cursor.initial?.done) this.emit([]);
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
