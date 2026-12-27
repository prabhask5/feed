// The page's side of the worker that counts: a year for its back page, and every day's thoughts.
import type { CountAnswer, CountAsk, CountedYear } from "@/workers/back.worker";
import { storeName } from "./journal";

export type { CountedYear };

let worker: Worker | undefined;
let asked = 0;
const waiting = new Map<number, (answer: CountAnswer) => void>();

async function ask(what: { year: number; today: string } | { days: true }): Promise<CountAnswer> {
  if (!worker) {
    worker = new Worker("/demo/workers/back.js");
    // (As the one that syncs: see `startSync`.)
    addEventListener("pagehide", () => worker?.terminate(), { once: true });
    worker.addEventListener("message", (event: MessageEvent<CountAnswer>) => {
      waiting.get(event.data.id)?.(event.data);
      waiting.delete(event.data.id);
    });
  }
  const id = ++asked;
  const answer = await new Promise<CountAnswer>((resolve) => {
    waiting.set(id, resolve);
    (worker as Worker).postMessage({ id, name: storeName(), ...what } satisfies CountAsk);
  });
  if ("error" in answer) throw new Error(answer.error);
  return answer;
}

export async function countYear(year: number, today: string): Promise<CountedYear> {
  return ((await ask({ year, today })) as { year: CountedYear }).year;
}

/** Every day that has a thought, with how many. */
export async function countDays(): Promise<[string, number][]> {
  return ((await ask({ days: true })) as { days: [string, number][] }).days;
}
