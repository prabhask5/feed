// The almanac, off the main thread (spec 12). The years are read back from the device when
// the worker starts, the ones that changed are worked out again, and the life is added up
// from them. The demo's invented archive is worked out the same way, from memory.
/// <reference lib="webworker" />
import { AlmanacKeeper, Store } from "@feed/local";
import {
  definingWords,
  type LifeStats,
  lifeStats,
  newPlaces,
  type PlaceCount,
  statThought,
  yearStats,
  type YearStats,
} from "@feed/shared/almanac";
import type { Thought } from "@feed/shared";
import { archive, type ArchiveName, generateArchive } from "@feed/shared/seed";

type Ask =
  | {
      type: "open";
      source: { kind: "journal" } | { kind: "demo"; archive: ArchiveName; end: string };
    }
  | { type: "year"; id: number; year: number }
  /** Of the demo only (the journal's thoughts are read by the page, from the device): thoughts by id, or of a day. */
  | { type: "thoughts"; id: number; ids?: string[]; date?: string };
export interface YearAnswer {
  stats: YearStats | null;
  /** The words that were this year's more than any other's, and the places first written at in it. */
  words: { word: string; weight: number; count: number }[];
  fresh: PlaceCount[];
  /** The years before and after it that have thoughts. */
  before: number | null;
  after: number | null;
}
export type AlmanacAnswer =
  | {
      type: "life";
      life: LifeStats;
      ms: number;
      worked: number;
      /** Of the demo: how long the slowest year took to work out, and how long adding the life up from its years. */
      slowestYearMs?: number;
      sumMs?: number;
    }
  | ({ type: "year"; id: number } & YearAnswer)
  | { type: "thoughts"; id: number; thoughts: Thought[] };

const post = (answer: AlmanacAnswer) => self.postMessage(answer);
let all: (() => YearStats[]) | undefined;
let demo: Map<string, Thought> | undefined;
let ready: Promise<void> | undefined;

async function openJournal(): Promise<void> {
  const began = performance.now();
  const store = await Store.open();
  const keeper = new AlmanacKeeper(store);
  await keeper.open();
  all = () => keeper.all();
  post({
    type: "life",
    life: keeper.life(),
    ms: performance.now() - began,
    worked: keeper.worked.length,
  });
  // The journal changes while the almanac is open: its years are worked out again, a moment after.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  const learn = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (busy) return learn();
      busy = true;
      try {
        const started = performance.now();
        const worked = await keeper.catchUp();
        if (worked.length > 0)
          post({
            type: "life",
            life: keeper.life(),
            ms: performance.now() - started,
            worked: worked.length,
          });
      } finally {
        busy = false;
      }
    }, 200);
  };
  store.onChange(learn);
  store.onPlaces(learn);
}

function openDemo(name: ArchiveName, end: string): void {
  const began = performance.now();
  const years = new Map<number, ReturnType<typeof statThought>[]>();
  const thoughts = generateArchive(archive(name, end));
  demo = new Map(thoughts.map((thought) => [thought.id, thought]));
  for (const thought of thoughts) {
    const year = Number(thought.localDate.slice(0, 4));
    const list = years.get(year);
    if (list) list.push(statThought(thought));
    else years.set(year, [statThought(thought)]);
  }
  let slowestYearMs = 0;
  const stats = [...years]
    .sort((a, b) => a[0] - b[0])
    .map(([year, list]) => {
      const started = performance.now();
      const worked = yearStats(year, list);
      slowestYearMs = Math.max(slowestYearMs, performance.now() - started);
      return worked;
    });
  all = () => stats;
  const summing = performance.now();
  const life = lifeStats(stats);
  const sumMs = performance.now() - summing;
  post({
    type: "life",
    life,
    ms: performance.now() - began,
    worked: stats.length,
    slowestYearMs,
    sumMs,
  });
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
    if (!all) return;
    if (ask.type === "thoughts") {
      const found = ask.ids
        ? ask.ids.flatMap((id) => demo?.get(id) ?? [])
        : [...(demo?.values() ?? [])]
            .filter((thought) => thought.localDate === ask.date)
            .sort((a, b) => b.writtenAt - a.writtenAt);
      return post({ type: "thoughts", id: ask.id, thoughts: found });
    }
    const years = all();
    const stats = years.find((year) => year.year === ask.year) ?? null;
    post({
      type: "year",
      id: ask.id,
      stats,
      words: stats ? definingWords(stats, years) : [],
      fresh: stats ? newPlaces(stats, years) : [],
      before: years.filter((year) => year.year < ask.year).at(-1)?.year ?? null,
      after: years.find((year) => year.year > ask.year)?.year ?? null,
    });
  });
});
