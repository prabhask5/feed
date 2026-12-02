// Thoughts brought in from a file (spec 15). Apart from the store, so that the page that
// only writes one thought at a time does not carry it.
import { tagsOf } from "@feed/shared/tags";
import { localDate } from "@feed/shared/time";
import { request } from "./idb.ts";
import { notePinned, paged, round5, S, type Store, uuidv7 } from "./store.ts";
import type { PlaceRow, SketchRow, ThoughtRow } from "./types.ts";

/** Thoughts read from a file, and what they point at (spec 15). A thought that answers another comes after it. */
export interface Incoming {
  thoughts: {
    id: string;
    body: string;
    written_at: string;
    tz: string;
    /** The name of its place. */
    place?: string | null;
    lat?: number | null;
    lng?: number | null;
    accuracy_m?: number | null;
    reply_to?: string | null;
    prompt_id?: string | null;
    sketch_id?: string | null;
    pinned?: boolean;
    /** `import:<format>`, or what a Feed export says it was. */
    source: string;
  }[];
  sketches?: (SketchRow & { data: string })[];
  /** Cards of the owner's own that thoughts in the file were written under. */
  prompts?: { id: string; text: string }[];
}

/**
 * Brings thoughts in from a file (spec 15), a batch in one breath. Each has its id already;
 * one the device has, in the trash or not, is left as it is, so bringing the same file in
 * again brings nothing. A place is found by its name, or made; a drawing and a card of the
 * owner's own come with the thought that points at them. Everything goes through the
 * outbox like any other writing. Resolves with how many were new.
 */
export async function bringIn(store: Store, batch: Incoming): Promise<number> {
  const added: string[] = [];
  let placed = false;
  await store.write(async (stores, queue) => {
    const thoughts = stores[S.thoughts] as IDBObjectStore;
    const places = stores[S.places] as IDBObjectStore;
    const byName = new Map<string, PlaceRow>();
    for (const place of (await request(places.getAll())) as PlaceRow[])
      byName.set(place.name, place);
    const sketches = new Map((batch.sketches ?? []).map((sketch) => [sketch.id, sketch]));
    const cards = new Map((batch.prompts ?? []).map((card) => [card.id, card]));
    const pins: { id: string; pinned: boolean }[] = [];
    const now = new Date().toISOString();
    for (const one of batch.thoughts) {
      if (await request(thoughts.getKey(one.id))) continue;
      const sketch = one.sketch_id ? sketches.get(one.sketch_id) : undefined;
      if (sketch && !(await request((stores[S.sketches] as IDBObjectStore).getKey(sketch.id)))) {
        (stores[S.sketches] as IDBObjectStore).put(sketch);
        queue({ op_id: uuidv7(), kind: "sketch.create", sketch }, one.id);
      }
      const card = one.prompt_id ? cards.get(one.prompt_id) : undefined;
      if (card && !(await request((stores[S.prompts] as IDBObjectStore).getKey(card.id)))) {
        (stores[S.prompts] as IDBObjectStore).put({ ...card, is_builtin: false });
        queue({ op_id: uuidv7(), kind: "prompt.create", prompt: card }, one.id);
      }
      let place = one.place ? byName.get(one.place) : undefined;
      if (one.place && !place) {
        place = {
          id: uuidv7(),
          name: one.place.slice(0, 200),
          lat: one.lat ?? null,
          lng: one.lng ?? null,
          source: "owner",
        };
        places.add(place);
        byName.set(one.place, place);
        queue({ op_id: uuidv7(), kind: "place.create", place }, one.id);
        placed = true;
      }
      const moment = Date.parse(one.written_at);
      const row: ThoughtRow = paged({
        id: one.id,
        body: one.body,
        // A drawing that did not come with the file is not pointed at.
        sketch_id: sketch ? sketch.id : null,
        written_at: new Date(moment).toISOString(),
        tz: one.tz,
        local_date: localDate(moment, one.tz),
        lat: one.lat == null ? null : round5(one.lat),
        lng: one.lng == null ? null : round5(one.lng),
        accuracy_m: one.accuracy_m ?? null,
        place_id: place?.id ?? null,
        weather: null,
        reply_to: one.reply_to ?? null,
        // A card that is neither in the file nor on the device is not pointed at.
        prompt_id:
          one.prompt_id &&
          (card || (await request((stores[S.prompts] as IDBObjectStore).getKey(one.prompt_id))))
            ? one.prompt_id
            : null,
        map_x: null,
        map_y: null,
        pinned: one.pinned ?? false,
        source: one.source,
        revision: 1,
        tags: tagsOf(one.body),
        created_at: now,
        updated_at: now,
        deleted_at: null,
        edit_conflict: false,
        seq: 0,
      });
      thoughts.add(row);
      if (row.pinned) pins.push({ id: row.id, pinned: true });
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
        pinned,
        source,
      } = row;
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
            pinned,
            source,
          },
        },
        id,
      );
      added.push(id);
    }
    await notePinned(stores[S.meta] as IDBObjectStore, pins);
  }, []);
  if (added.length > 0) store.emit(null);
  if (placed) store.emitPlaces();
  return added.length;
}
