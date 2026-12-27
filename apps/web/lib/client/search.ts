// The page's side of search (spec 11): one worker, asked as the owner types. An answer to a
// question that has since been replaced is dropped.
import { storeName } from "./journal";
import type { Order } from "@feed/shared/search/index";

export interface SearchResult {
  total: number;
  ids: string[];
}
type Answer =
  | { type: "ready"; size: number; opened: "read" | "made" }
  | { type: "changed"; size: number }
  | { type: "found"; id: number; total: number; ids: string[] };

let worker: Worker | undefined;
let asked = 0;
const waiting = new Map<number, (result: SearchResult) => void>();
const changed = new Set<() => void>();
const ready: ((opened: "read" | "made") => void)[] = [];

function start(): Worker {
  if (worker) return worker;
  worker = new Worker("/demo/workers/search.js");
  // (As the one that syncs: see `startSync`.)
  addEventListener("pagehide", () => worker?.terminate(), { once: true });
  worker.addEventListener("message", (event: MessageEvent<Answer>) => {
    const answer = event.data;
    if (answer.type === "found") {
      waiting.get(answer.id)?.({
        total: answer.total,
        ids: answer.ids,
      });
      waiting.delete(answer.id);
    } else if (answer.type === "changed") for (const listener of changed) listener();
    else for (const told of ready.splice(0)) told(answer.opened);
  });
  worker.postMessage({ type: "open", name: storeName() });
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

/** Calls back when the journal has changed under a search: the same question may have another answer. */
export function onSearchChanged(listener: () => void): () => void {
  changed.add(listener);
  return () => changed.delete(listener);
}
