// The feed's worker: builds the rows of the whole archive and works out the height of every
// thought, off the main thread. It answers at once with the rows and rough heights, then
// sends true heights newest first, so the top of the feed is exact before anyone can scroll.
// The thoughts are the demo's invented ones or the device's own; the journal's change, and
// the rows are then built and sent again.
import { Store } from "@feed/local";
import { hash } from "@feed/paper/geometry";
import { type Thought } from "@feed/shared";
import { archive, archiveStart, dayCount, generateDay } from "@feed/shared/seed";
import { dateOfDay, dayNumber } from "@feed/shared/time";
import { thoughtHeight } from "../lib/feed/layout.ts";
import {
  type FeedSource,
  type FromWorker,
  type ToWorker,
  type YearFacts,
} from "../lib/feed/protocol.ts";
import { buildRows, THOUGHT, type Rows } from "../lib/feed/rows.ts";
import { toThought } from "../lib/journal/thought.ts";

const scope = self as unknown as {
  onmessage: (event: MessageEvent<ToWorker>) => void;
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
};

/** Where thoughts come from. Days are numbered as `dayNumber` numbers them. */
interface Source {
  /** How many thoughts each day has, for the days that have any. */
  counts(): Promise<Map<number, number>>;
  /** The thoughts of the days from `from` to `to`, each day's newest first. */
  thoughts(from: number, to: number): Promise<Map<number, Thought[]>>;
  pinned(): Promise<Thought[]>;
  /** Calls back when thoughts change: with the ones that did, or null for "many". */
  watch?(changed: (ids: string[] | null) => void): void;
  /** Some thoughts, as they now are; one that is gone is left out. */
  byIds?(ids: string[]): Promise<Thought[]>;
  /** The ids of a day's thoughts, newest first. */
  idsOf?(day: number): Promise<string[]>;
}

function demoSource(name: Extract<FeedSource, { kind: "demo" }>): Source {
  const spec = archive(name.archive, name.end);
  const [start, end] = [dayNumber(archiveStart(spec)), dayNumber(spec.end)];
  return {
    async counts() {
      const counts = new Map<number, number>();
      for (let day = start; day <= end; day++) {
        const n = dayCount(spec, dateOfDay(day));
        if (n > 0) counts.set(day, n);
      }
      return counts;
    },
    async thoughts(from, to) {
      const days = new Map<number, Thought[]>();
      for (let day = Math.max(from, start); day <= Math.min(to, end); day++) {
        days.set(day, generateDay(spec, dateOfDay(day)).reverse());
      }
      return days;
    },
    // The newest pinned thoughts, looked for in the last two years: as far back as a pin
    // is likely to matter on the first screen.
    async pinned() {
      const pinned: Thought[] = [];
      for (let day = end; day > end - 730 && day >= start && pinned.length < 3; day--) {
        pinned.push(...generateDay(spec, dateOfDay(day)).filter((t) => t.pinned));
      }
      return pinned.slice(0, 3);
    },
  };
}

async function journalSource(): Promise<Source> {
  const store = await Store.open();
  return {
    async counts() {
      const counts = new Map<number, number>();
      for (const [date, n] of await store.dayCounts()) counts.set(dayNumber(date), n);
      return counts;
    },
    async thoughts(from, to) {
      const days = new Map<number, Thought[]>();
      for (const row of await store.between(dateOfDay(from), dateOfDay(to))) {
        const day = dayNumber(row.local_date);
        let list = days.get(day);
        if (!list) days.set(day, (list = []));
        list.push(toThought(row));
      }
      return days;
    },
    pinned: async () => (await store.pinned()).slice(0, 3).map((row) => toThought(row)),
    watch: (changed) => void store.onChange(changed),
    byIds: async (ids) => (await store.many(ids)).map((row) => toThought(row)),
    idsOf: (day) => store.idsOf(dateOfDay(day)),
  };
}

let source: Source | undefined;
let rows: Rows | undefined;
let counts = new Map<number, number>();
let width = 0;
/** Counts up with every set of rows sent, so that heights for an older set are not used. */
let edition = 0;
/** Counts up with every request for heights, so that an older run stops. */
let run = 0;
/** Each day's heights as last worked out, for this width: a day that has not changed is not measured again. */
let known = new Map<number, Float32Array>();
/**
 * For a day that has changed while the feed was open, which thought each of those heights
 * is of: when it changes again, only the thoughts that are new or different are read. A day
 * may hold thousands, and reading them all would keep the next thought from being saved.
 */
const idsOf = new Map<number, string[]>();

const pause = () => new Promise<void>((resolve) => setTimeout(resolve));
const cityOf = (place: string) => place.split(", ").at(-1) ?? place;

/** Builds the rows from the counts, with every height that is already known in place. */
function build(): Rows {
  const days = [...counts.keys()];
  const made = days.length
    ? buildRows(Math.min(...days), Math.max(...days), (day) => counts.get(day) ?? 0)
    : buildRows(0, -1, () => 0);
  for (let i = 0; i < made.kinds.length; i++) {
    if (made.kinds[i] !== THOUGHT) continue;
    const heights = known.get(made.values[i] as number);
    const height = heights?.[made.counts[i] as number];
    if (height) made.heights[i] = height;
  }
  return made;
}

/** Works out the heights of days just read, for those not yet known. */
function learn(days: Map<number, Thought[]>): void {
  for (const [day, thoughts] of days) {
    if (known.has(day)) continue;
    known.set(
      day,
      Float32Array.from(thoughts, (t) => thoughtHeight(t, hash(t.id), width)),
    );
    // Which thought each height is of, so that a change to the day reads only what is new.
    if (source?.idsOf) {
      idsOf.set(
        day,
        thoughts.map((t) => t.id),
      );
    }
  }
}

/** How many of the newest thoughts are measured before any rows are sent. */
const HEAD = 80;

/**
 * The newest days, measured before the rows go to the page: what the feed first paints is
 * then at its true height. A row painted at a rough height and corrected a moment later
 * moves everything under it (a layout shift on the first screen).
 */
async function head(): Promise<void> {
  if (!source) return;
  const days = [...counts.keys()].sort((a, b) => b - a);
  let [oldest, wanted, seen] = [Infinity, false, 0];
  for (const day of days) {
    oldest = day;
    wanted ||= !known.has(day);
    seen += counts.get(day) ?? 0;
    if (seen >= HEAD) break;
  }
  if (wanted) learn(await source.thoughts(oldest, days[0] as number));
}

async function measure(): Promise<void> {
  if (!source || !rows) return;
  const mine = ++run;
  const [of, at] = [rows, edition];
  // The journal's days are read from the device, which answers one reader at a time: a
  // smaller piece here lets the page's own reads, of what is about to be on screen, in between.
  const CHUNK = source.idsOf ? 500 : 1500;
  for (let from = 0; from < of.kinds.length; from += CHUNK) {
    const heights = of.heights.slice(from, from + CHUNK);
    // The days this stretch of rows covers that have not been measured yet, read in one go.
    let [oldest, newest] = [Infinity, -Infinity];
    for (let i = 0; i < heights.length; i++) {
      const day = of.values[from + i] as number;
      if (of.kinds[from + i] !== THOUGHT || known.has(day)) continue;
      [oldest, newest] = [Math.min(oldest, day), Math.max(newest, day)];
    }
    // Nothing here was unmeasured: the rows went to the page with these heights already in
    // them, and there is nothing to add. (When the feed is counted again and most days are
    // as they were, that is nearly every stretch.)
    if (newest < oldest) continue;
    const days = await source.thoughts(oldest, newest);
    if (mine !== run) return;
    learn(days);
    for (let i = 0; i < heights.length; i++) {
      if (of.kinds[from + i] !== THOUGHT) continue;
      const height = known.get(of.values[from + i] as number)?.[of.counts[from + i] as number];
      if (height) heights[i] = height;
    }
    scope.postMessage({ type: "heights", from, heights, width, edition: at }, [heights.buffer]);
    await pause();
    if (mine !== run) return;
  }
}

/** Sends the rows as they now are. `changed`: the days whose thoughts are not what they were. */
async function send(changed?: number[] | null): Promise<void> {
  if (!source) return;
  const pinned = await source.pinned();
  await head();
  rows = build();
  edition++;
  scope.postMessage({
    type: "rows",
    rows: { ...rows, heights: rows.heights.slice() },
    pinned,
    changed,
    edition,
  });
  void measure();
}

// The journal changed. Many changes come close together (a first sync brings hundreds of
// pages): they are taken up at most a few times a second.
let pending: Set<string> | null | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
function changedThoughts(ids: string[] | null): void {
  if (ids === null) pending = null;
  else if (pending !== null) for (const id of ids) (pending ??= new Set()).add(id);
  // A thought or two (the owner has just written) is taken up at once.
  // And so are the first thoughts of all: a journal that was empty a moment ago is a first
  // sync arriving, and its first page is what the owner is waiting for.
  timer ??= setTimeout(() => void refresh(), ids === null && counts.size > 0 ? 120 : 0);
}

let refreshing = false;
async function refresh(): Promise<void> {
  timer = undefined;
  // One at a time: what changes while the rows are being made is taken up in the next round.
  if (refreshing) return;
  refreshing = true;
  try {
    while (pending !== undefined) await round();
  } finally {
    refreshing = false;
  }
}

async function round(): Promise<void> {
  const ids = pending;
  pending = undefined;
  if (!source || ids === undefined) return;
  const recount = async () => {
    // Many thoughts, or nobody can say which: everything is counted again. What was measured
    // of a day is kept if the day has as many thoughts as it had: a first sync brings a
    // lifetime in hundreds of pages, and measuring all of it afresh at each would leave the
    // feed on rough heights for as long as the sync lasts and some seconds after. (A day whose
    // thoughts changed and not their number is put right by the page, which measures what it draws.)
    const before = counts;
    counts = await (source as Source).counts();
    for (const day of [...known.keys()]) {
      if (before.get(day) === counts.get(day)) continue;
      known.delete(day);
      idsOf.delete(day);
    }
    return send(null);
  };
  if (ids === null || !source.byIds || !source.idsOf) return recount();
  // A few thoughts. Only their days are looked at, and of those days only what is new.
  const changed = await source.byIds([...ids]);
  const days = new Set(changed.map((t) => dayNumber(t.localDate)));
  // A thought that is gone, or in the trash now, left a day: which one, only a recount can say.
  if (changed.length < ids.size) return recount();
  if (days.size === 0) return;
  const fresh = new Map(changed.map((t) => [t.id, t]));
  for (const day of days) {
    const order = await source.idsOf(day);
    if (order.length === 0) counts.delete(day);
    else counts.set(day, order.length);
    const [before, heights] = [idsOf.get(day), known.get(day)];
    const was = new Map<string, number>();
    if (before && heights) before.forEach((id, i) => was.set(id, heights[i] as number));
    // Thoughts not measured before, and not among those just read, are read now.
    const unread = order.filter((id) => !was.has(id) && !fresh.has(id));
    for (const t of unread.length ? await source.byIds(unread) : []) fresh.set(t.id, t);
    known.set(
      day,
      Float32Array.from(order, (id) => {
        const t = fresh.get(id);
        return t ? thoughtHeight(t, hash(t.id), width) : (was.get(id) ?? 0);
      }),
    );
    idsOf.set(day, order);
  }
  await send([...days]);
}

async function yearFacts(year: number): Promise<YearFacts> {
  const facts: YearFacts = { year, thoughts: 0, places: [] };
  if (!source) return facts;
  const places = new Map<string, number>();
  const days = await source.thoughts(dayNumber(`${year}-01-01`), dayNumber(`${year}-12-31`));
  // Oldest day first, and within a day the oldest thought first: the year from its start.
  for (const day of [...days.keys()].sort((a, b) => a - b)) {
    const thoughts = (days.get(day) as Thought[]).toReversed();
    if (thoughts.length === 0) continue;
    facts.thoughts += thoughts.length;
    facts.first ??= thoughts.find((t) => t.body);
    facts.last = thoughts.findLast((t) => t.body) ?? facts.last;
    for (const t of thoughts) {
      if (t.place) places.set(cityOf(t.place), (places.get(cityOf(t.place)) ?? 0) + 1);
    }
  }
  facts.places = [...places]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name]) => name);
  return facts;
}

scope.onmessage = ({ data }) => {
  if (data.type === "open") {
    width = data.width;
    void (async () => {
      source = data.source.kind === "demo" ? demoSource(data.source) : await journalSource();
      // Watched from before the journal is first read. Watched from after, whatever arrived
      // in between was never drawn: a first sync that landed while the days were being
      // counted left a feed with no thoughts on it, for good (it was the journal's baseline
      // "not found" on hosted runners, and a second device that never showed a thought).
      // What arrives meanwhile waits its turn, as it does during any other round.
      source.watch?.(changedThoughts);
      refreshing = true;
      try {
        counts = await source.counts();
        await send();
      } finally {
        refreshing = false;
      }
      if (pending !== undefined) void refresh();
    })();
  } else if (data.type === "width") {
    width = data.width;
    known = new Map();
    idsOf.clear();
    void measure();
  } else {
    void yearFacts(data.year).then((facts) => scope.postMessage({ type: "year", facts }));
  }
};
