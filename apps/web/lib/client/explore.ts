// What the doorways read from the device (spec 11), apart from what the search index counts.
import type { ThoughtRow } from "@feed/local";
import { drawDay } from "@feed/shared/riffle";
import { journal } from "./journal";

const pad = (n: number) => String(n).padStart(2, "0");
/** Today's date on this device's clock. */
export function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * The thoughts of today's date in each earlier year that has any, the most recent year first.
 * Asked a year at a time, of that one day: the journal's page asks this while it is being
 * used, and must not be made to read through every day of a lifetime to answer it.
 */
export async function onThisDay(date = today()): Promise<{ year: number; rows: ThoughtRow[] }[]> {
  const store = await journal();
  const first = await store.firstDate();
  if (!first) return [];
  const found: { year: number; rows: ThoughtRow[] }[] = [];
  for (let year = Number(date.slice(0, 4)) - 1; year >= Number(first.slice(0, 4)); year--) {
    const rows = await store.day(`${year}${date.slice(4)}`);
    if (rows.length > 0) found.push({ year, rows });
  }
  return found;
}

/**
 * A thought at random, the older the likelier: a day is drawn with a weight of its thoughts
 * times its age in years (and one), then a thought of that day. The same seed draws the same
 * thought from the same journal.
 */
export async function riffle(seed: number, date = today()): Promise<ThoughtRow | undefined> {
  const store = await journal();
  const drawn = drawDay(await store.dayCounts(), seed, date);
  return drawn && (await store.slice(drawn.day, drawn.index, 1))[0];
}

/** The chains of thoughts that answer earlier ones, each from its first thought on, the longest first. */
export async function threads(): Promise<ThoughtRow[][]> {
  const store = await journal();
  const replies = await store.replies();
  const answers = new Map<string, ThoughtRow[]>();
  for (const reply of replies) {
    answers.set(reply.reply_to as string, [
      ...(answers.get(reply.reply_to as string) ?? []),
      reply,
    ]);
  }
  // A thread begins with a thought that is answered and answers nothing.
  const replying = new Set(replies.map((reply) => reply.id));
  const roots = (await store.many([...answers.keys()].filter((id) => !replying.has(id)))).filter(
    (row) => !row.deleted_at,
  );
  return roots
    .map((root) => {
      const chain = [root];
      const queue = [root.id];
      while (queue.length) {
        const next = (answers.get(queue.shift() as string) ?? []).sort((a, b) =>
          a.written_at < b.written_at ? -1 : 1,
        );
        chain.push(...next);
        queue.push(...next.map((row) => row.id));
      }
      return chain.sort((a, b) => (a.written_at < b.written_at ? -1 : 1));
    })
    .sort((a, b) => b.length - a.length || (a[0]!.written_at < b[0]!.written_at ? 1 : -1));
}

export interface Town {
  name: string;
  lat: number;
  lng: number;
  size: number;
}
let towns: Worker | undefined;
let askedTowns = 0;
const waiting = new Map<string, (found: Town[]) => void>();
/**
 * The largest towns in a box (south, west, north, east), for the map when it is brought
 * nearer (spec 11): read from the list of towns the device has for naming places, in that
 * list's worker. With no list to be had, none.
 */
export function townsIn(box: [number, number, number, number], most: number): Promise<Town[]> {
  if (!towns) {
    towns = new Worker("/workers/places.js");
    towns.addEventListener("message", (event: MessageEvent<{ id: string; towns?: Town[] }>) => {
      waiting.get(event.data.id)?.(event.data.towns ?? []);
      waiting.delete(event.data.id);
    });
  }
  const id = `t${++askedTowns}`;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    (towns as Worker).postMessage({ id, box, most });
  });
}
