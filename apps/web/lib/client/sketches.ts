// The page's side of the drawing engine (spec 09). A sketch's strokes come from the device,
// or from the server the first time it is looked at on a device that did not draw it; they
// are read and written in a worker, and what is read is kept for as long as the page is open.
import type { Drawing, Sketch } from "@feed/ink";
import { journal } from "./journal";

type Answer = { id: string; drawing?: Drawing | null; sketch?: Sketch | null; data?: string };

let worker: Worker | undefined;
let asked = 0;
const waiting = new Map<string, (answer: Answer) => void>();

function ask(message: Record<string, unknown>): Promise<Answer> {
  if (!worker) {
    worker = new Worker("/workers/ink.js");
    worker.addEventListener("message", (event: MessageEvent<Answer>) => {
      waiting.get(event.data.id)?.(event.data);
      waiting.delete(event.data.id);
    });
  }
  const id = String(++asked);
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    (worker as Worker).postMessage({ ...message, id });
  });
}

/** A sketch written down, as it is kept and sent. */
export async function writeSketch(sketch: Sketch): Promise<string> {
  const { data } = await ask({ kind: "write", sketch });
  if (!data) throw new Error("The sketch could not be written down.");
  return data;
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
    // Kept, within the room a device gives to fetched drawings (spec 06).
    await (await import("@feed/local/kept")).keepSketch(await journal(), row);
    return row.data;
  } catch {
    return undefined;
  }
}

const strokesOf = async (id: string) =>
  (await (await journal()).sketch(id))?.data ?? (await fetchStrokes(id));

const drawn = new Map<string, Promise<Drawing | null>>();

/** The drawing of a sketch, or null when it cannot be had (no network yet, or not readable). */
export function drawingOf(id: string): Promise<Drawing | null> {
  let made = drawn.get(id);
  if (!made) {
    made = (async () => {
      const data = await strokesOf(id);
      return data ? ((await ask({ kind: "draw", data })).drawing ?? null) : null;
    })();
    drawn.set(id, made);
    // One that could not be had is asked for again the next time it is wanted.
    void made.then((result) => result === null && drawn.delete(id));
    if (drawn.size > 300) drawn.delete(drawn.keys().next().value as string);
  }
  return made;
}

/** A sketch as its strokes, to be watched being drawn again. */
export async function sketchOf(id: string): Promise<Sketch | null> {
  const data = await strokesOf(id);
  return data ? ((await ask({ kind: "strokes", data })).sketch ?? null) : null;
}
