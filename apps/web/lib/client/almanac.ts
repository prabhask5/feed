// The page's side of the almanac (spec 12): one worker, which counts.
import type { Thought } from "@feed/shared";
import type { LifeStats } from "@feed/shared/almanac";
import type { ArchiveName } from "@feed/shared/seed";
import { underSky } from "@/lib/journal/sky";
import { toThought } from "@/lib/journal/thought";
import type { AlmanacAnswer, YearAnswer } from "@/workers/almanac.worker";
import { journal } from "./journal";
import { placeNames } from "./place-names";

export type AlmanacSource =
  { kind: "journal" } | { kind: "demo"; archive: ArchiveName; end: string };

let worker: Worker | undefined;
let asked = 0;
let life: { life: LifeStats; ms: number; worked: number } | undefined;
const lives = new Set<(now: NonNullable<typeof life>) => void>();
const waiting = new Map<number, (answer: YearAnswer) => void>();
const reading = new Map<number, (thoughts: Thought[]) => void>();

function start(source: AlmanacSource): Worker {
  if (worker) return worker;
  worker = new Worker("/workers/almanac.js");
  worker.addEventListener("message", (event: MessageEvent<AlmanacAnswer>) => {
    const answer = event.data;
    if (answer.type === "life") {
      life = { life: answer.life, ms: answer.ms, worked: answer.worked };
      for (const listener of lives) listener(life);
    } else if (answer.type === "thoughts") {
      reading.get(answer.id)?.(answer.thoughts);
      reading.delete(answer.id);
    } else {
      waiting.get(answer.id)?.(answer);
      waiting.delete(answer.id);
    }
  });
  worker.postMessage({ type: "open", source });
  return worker;
}

/** Calls back with the life as it is counted, now and whenever the journal changes. Returns how to stop. */
export function watchLife(
  source: AlmanacSource,
  listener: (now: { life: LifeStats; ms: number; worked: number }) => void,
): () => void {
  lives.add(listener);
  start(source);
  if (life) listener(life);
  return () => lives.delete(listener);
}

export function yearBook(source: AlmanacSource, year: number): Promise<YearAnswer> {
  const id = ++asked;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    start(source).postMessage({ type: "year", id, year });
  });
}

/** Thoughts to draw: some by id (in that order), or those of a day, newest first. */
export async function thoughtsOf(
  source: AlmanacSource,
  what: { ids: string[] } | { date: string },
): Promise<Thought[]> {
  if (source.kind === "demo") {
    const id = ++asked;
    return new Promise((resolve) => {
      reading.set(id, resolve);
      start(source).postMessage({ type: "thoughts", id, ...what });
    });
  }
  const [store, names] = [await journal(), await placeNames()];
  const rows = "ids" in what ? await store.many(what.ids) : await store.day(what.date);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = "ids" in what ? what.ids.flatMap((id) => byId.get(id) ?? []) : rows;
  return ordered.filter((row) => !row.deleted_at).map((row) => underSky(toThought(row, names)));
}
