// Search, off the main thread (spec 11). The index is read back from the device when the
// worker starts (or made, the first time), kept current as the journal changes, and asked
// between keystrokes. The demo's invented archive can be searched the same way, from memory.
/// <reference lib="webworker" />
import { SearchKeeper, Store } from "@feed/local";
import { searchDoc } from "@feed/shared/search/doc";
import {
  type Contents,
  type Found,
  type Order,
  SearchIndex,
  type When,
} from "@feed/shared/search/index";
import { parseQuery } from "@feed/shared/search/query";
import { archive, type ArchiveName, generateArchive } from "@feed/shared/seed";

type Ask =
  | {
      type: "open";
      source: { kind: "journal" } | { kind: "demo"; archive: ArchiveName; end: string };
    }
  | { type: "query"; id: number; text: string; order?: Order; limit?: number }
  | { type: "when"; id: number; text: string }
  | { type: "contents"; id: number };
export type SearchAnswer =
  | { type: "ready"; size: number; opened: "read" | "made" | "demo"; ms: number }
  | { type: "changed"; size: number }
  | {
      type: "found";
      id: number;
      total: number;
      ids: string[];
      years: [number, number][];
      ms: number;
    }
  | { type: "when"; id: number; when: Omit<When, "months"> & { months: [string, number][] } }
  | { type: "contents"; id: number; contents: Contents };

const post = (answer: SearchAnswer) => self.postMessage(answer);
let search: ((text: string, options: { order?: Order; limit?: number }) => Found) | undefined;
let when: ((text: string) => When) | undefined;
let contents: (() => Contents) | undefined;
let ready: Promise<void> | undefined;

async function openJournal(): Promise<void> {
  const began = performance.now();
  const store = await Store.open();
  const keeper = new SearchKeeper(store);
  await keeper.open();
  search = (text, options) => keeper.search(text, options);
  when = (text) => keeper.when(text);
  contents = () => keeper.contents();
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

function openDemo(name: ArchiveName, end: string): void {
  const began = performance.now();
  const index = new SearchIndex();
  for (const thought of generateArchive(archive(name, end))) index.add(searchDoc(thought));
  search = (text, options) => index.search(parseQuery(text), options);
  when = (text) => index.when(parseQuery(text));
  contents = () => index.contents();
  index.search(parseQuery(""), { limit: 1 });
  post({ type: "ready", size: index.size, opened: "demo", ms: performance.now() - began });
}

self.addEventListener("message", (event: MessageEvent<Ask>) => {
  const ask = event.data;
  if (ask.type === "open") {
    const { source } = ask;
    ready ??=
      source.kind === "demo"
        ? Promise.resolve(openDemo(source.archive, source.end))
        : openJournal();
    return;
  }
  void (ready ?? Promise.resolve()).then(() => {
    if (!search || !when || !contents) return;
    if (ask.type === "when") {
      const counted = when(ask.text);
      return post({ type: "when", id: ask.id, when: { ...counted, months: [...counted.months] } });
    }
    if (ask.type === "contents")
      return post({ type: "contents", id: ask.id, contents: contents() });
    const began = performance.now();
    const found = search(ask.text, { order: ask.order, limit: ask.limit });
    post({
      type: "found",
      id: ask.id,
      total: found.total,
      ids: found.ids,
      years: [...found.perYear],
      ms: performance.now() - began,
    });
  });
});
