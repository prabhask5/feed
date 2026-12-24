// Search, off the main thread (spec 11). The index is read back from the device when the
// worker starts (or made, the first time), kept current as the journal changes, and asked
// between keystrokes.
/// <reference lib="webworker" />
import { SearchKeeper, Store } from "@feed/local";
import { type Found, type Order } from "@feed/shared/search/index";

type Ask =
  | {
      type: "open";
      /** The device's store to search: the journal's, or the demo's. */
      name?: string;
    }
  | { type: "query"; id: number; text: string; order?: Order; limit?: number };
export type SearchAnswer =
  | { type: "ready"; size: number; opened: "read" | "made"; ms: number }
  | { type: "changed"; size: number }
  | {
      type: "found";
      id: number;
      total: number;
      ids: string[];
      ms: number;
    };

const post = (answer: SearchAnswer) => self.postMessage(answer);
let search: ((text: string, options: { order?: Order; limit?: number }) => Found) | undefined;
let ready: Promise<void> | undefined;

async function open(name?: string): Promise<void> {
  const began = performance.now();
  const store = await Store.open(name ? { name } : {});
  const keeper = new SearchKeeper(store);
  await keeper.open();
  search = (text, options) => keeper.search(text, options);
  // The order of the thoughts is worked out now, not at the first keystroke.
  keeper.search("", { limit: 1 });
  post({
    type: "ready",
    size: keeper.size,
    opened: keeper.opened ?? "made",
    ms: performance.now() - began,
  });
  // The journal changes while search is open: what changed is taken in, a moment after.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  const learn = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (busy) return learn();
      busy = true;
      try {
        if (await keeper.catchUp()) {
          keeper.search("", { limit: 1 });
          post({ type: "changed", size: keeper.size });
        }
      } finally {
        busy = false;
      }
    }, 150);
  };
  store.onChange(learn);
  store.onPlaces(learn);
}

self.addEventListener("message", (event: MessageEvent<Ask>) => {
  const ask = event.data;
  if (ask.type === "open") {
    ready ??= open(ask.name);
    return;
  }
  void (ready ?? Promise.resolve()).then(() => {
    if (!search) return;
    const began = performance.now();
    const found = search(ask.text, { order: ask.order, limit: ask.limit });
    post({
      type: "found",
      id: ask.id,
      total: found.total,
      ids: found.ids,
      ms: performance.now() - began,
    });
  });
});
