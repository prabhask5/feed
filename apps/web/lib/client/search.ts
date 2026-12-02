// The page's side of search (spec 11): one worker, asked as the owner types. An answer to a
// question that has since been replaced is dropped.
import type { Contents, Order, When } from "@feed/shared/search/index";

export interface SearchResult {
  total: number;
  ids: string[];
  /** How many answers in each year. */
  years: Map<number, number>;
}
type Answer =
  | { type: "ready"; size: number; opened: "read" | "made" }
  | { type: "changed"; size: number }
  | { type: "found"; id: number; total: number; ids: string[]; years: [number, number][] }
  | { type: "when"; id: number; when: Omit<When, "months"> & { months: [string, number][] } }
  | { type: "contents"; id: number; contents: Contents };

let worker: Worker | undefined;
let asked = 0;
const waiting = new Map<number, (result: SearchResult) => void>();
const counting = new Map<number, (answer: When | Contents) => void>();
const changed = new Set<() => void>();
const ready: ((opened: "read" | "made") => void)[] = [];

function start(): Worker {
  if (worker) return worker;
  worker = new Worker("/workers/search.js");
  worker.addEventListener("message", (event: MessageEvent<Answer>) => {
    const answer = event.data;
    if (answer.type === "found") {
      waiting.get(answer.id)?.({
        total: answer.total,
        ids: answer.ids,
        years: new Map(answer.years),
      });
      waiting.delete(answer.id);
    } else if (answer.type === "when") {
      counting.get(answer.id)?.({ ...answer.when, months: new Map(answer.when.months) });
      counting.delete(answer.id);
    } else if (answer.type === "contents") {
      counting.get(answer.id)?.(answer.contents);
      counting.delete(answer.id);
    } else if (answer.type === "changed") for (const listener of changed) listener();
    else for (const told of ready.splice(0)) told(answer.opened);
  });
  worker.postMessage({ type: "open", source: { kind: "journal" } });
  return worker;
}

/**
 * Gets the index ready before the first question. Resolves with how: read back from the
 * device, or made from every thought (the first time).
 */
export function warmSearch(): Promise<"read" | "made"> {
  return new Promise((resolve) => {
    ready.push(resolve);
    start();
  });
}

export function searchFor(text: string, order: Order, limit: number): Promise<SearchResult> {
  const id = ++asked;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    start().postMessage({ type: "query", id, text, order, limit });
  });
}

/** When the thoughts that answer a query were written: by hour, by weekday, by month. */
export function whenFor(text: string): Promise<When> {
  const id = ++asked;
  return new Promise((resolve) => {
    counting.set(id, resolve as (answer: When | Contents) => void);
    start().postMessage({ type: "when", id, text });
  });
}

/** Every tag and every place, by the alphabet, with its days. */
export function contentsOf(): Promise<Contents> {
  const id = ++asked;
  return new Promise((resolve) => {
    counting.set(id, resolve as (answer: When | Contents) => void);
    start().postMessage({ type: "contents", id });
  });
}

/** Calls back when the journal has changed under a search: the same question may have another answer. */
export function onSearchChanged(listener: () => void): () => void {
  changed.add(listener);
  return () => changed.delete(listener);
}
