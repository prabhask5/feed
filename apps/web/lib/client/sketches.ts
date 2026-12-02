// A sketch ready to be drawn (spec 09): its strokes from the device, or from the server the
// first time it is looked at on a device that did not draw it, read in a worker, and kept for
// as long as the page is open.
import type { Drawing } from "@feed/ink";
import { journal } from "./journal";

let worker: Worker | undefined;
const waiting = new Map<string, (drawing: Drawing | null) => void>();
const drawn = new Map<string, Promise<Drawing | null>>();

function read(id: string, data: string): Promise<Drawing | null> {
  if (!worker) {
    worker = new Worker("/workers/ink.js");
    worker.addEventListener(
      "message",
      (event: MessageEvent<{ id: string; drawing: Drawing | null }>) => {
        waiting.get(event.data.id)?.(event.data.drawing);
        waiting.delete(event.data.id);
      },
    );
  }
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    (worker as Worker).postMessage({ id, data });
  });
}

/** The strokes of a sketch this device does not have: asked of the server once, and kept. */
async function fetchStrokes(id: string): Promise<string | undefined> {
  if (!navigator.onLine) return undefined;
  try {
    const session = await fetch("/api/v1/auth/session", { cache: "no-store" });
    if (!session.ok) return undefined;
    const { access_token, supabase_url, anon_key } = (await session.json()) as {
      access_token: string;
      supabase_url: string;
      anon_key: string;
    };
    const answer = await fetch(
      `${supabase_url}/rest/v1/fd_sketches?id=eq.${encodeURIComponent(id)}&select=id,data,aspect`,
      {
        headers: { apikey: anon_key, Authorization: `Bearer ${access_token}` },
      },
    );
    if (!answer.ok) return undefined;
    const [row] = (await answer.json()) as {
      id: string;
      data: string;
      aspect: "square" | "landscape" | "portrait";
    }[];
    if (!row) return undefined;
    await (await journal()).saveSketch(row);
    return row.data;
  } catch {
    return undefined;
  }
}

/** The drawing of a sketch, or null when it cannot be had (no network yet, or not readable). */
export function drawingOf(id: string): Promise<Drawing | null> {
  let made = drawn.get(id);
  if (!made) {
    made = (async () => {
      const kept = await (await journal()).sketch(id);
      const data = kept?.data ?? (await fetchStrokes(id));
      return data ? read(id, data) : null;
    })();
    drawn.set(id, made);
    // One that could not be had is asked for again the next time it is wanted.
    void made.then((result) => result === null && drawn.delete(id));
    if (drawn.size > 300) drawn.delete(drawn.keys().next().value as string);
  }
  return made;
}
