// How much of fetched drawings a device keeps (spec 06). Apart from the store: it is wanted
// only when a drawing has been fetched from the server.
import { request, transact } from "./idb.ts";
import { S, type Store } from "./store.ts";
import type { SketchRow } from "./types.ts";

/** 200 MB of strokes. */
export const KEPT_SKETCH_BYTES = 200_000_000;

/**
 * Keeps a drawing's strokes, as fetched from the server. Fetched strokes are kept up to
 * `room` bytes in all: beyond that the ones fetched longest ago are let go, and fetched
 * again if they are looked at. A drawing made on this device is not among them, and is
 * never let go.
 */
export async function keepSketch(
  store: Store,
  sketch: SketchRow,
  room = KEPT_SKETCH_BYTES,
): Promise<void> {
  await transact(store.db, [S.sketches, S.meta], "readwrite", async (stores) => {
    const sketches = stores[S.sketches] as IDBObjectStore;
    const meta = stores[S.meta] as IDBObjectStore;
    sketches.put(sketch);
    if (!sketch.data) return;
    const kept = ((await request(meta.get("fetched-sketches"))) as
      { order: [id: string, bytes: number][] } | undefined) ?? { order: [] };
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
    meta.put({ order }, "fetched-sketches");
  });
}
