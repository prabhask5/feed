"use client";

// The feed's list, virtualized. The worker sends the rows of the whole archive and the height
// of each; only the rows near the window are in the DOM, inside a spacer as tall as the whole
// feed. What the browser then measures of a rendered row replaces the worker's figure, and a
// change above the window is taken up by scrolling, so that nothing on screen moves.
import {
  type RefObject,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type Thought } from "@feed/shared";
import { atRest } from "@/lib/client/rest";
import {
  type FeedSource,
  type FromWorker,
  type ToWorker,
  type YearFacts,
} from "@/lib/feed/protocol";
import { DAY, offsetsOf, rowAt, type Rows, THOUGHT } from "@/lib/feed/rows";

/** How far beyond the window rows are kept, in window heights. */
const OVERSCAN = 1.5;
/**
 * The tallest the spacer is made. A browser lays out nothing taller than about 33 million
 * pixels (Firefox, 17 million), and forty years of thoughts are taller than that, so a long
 * feed is scrolled through a window of this height that is moved along it: see `rebase`.
 */
const TALLEST = 6_000_000;
/** How near the window's end the scroll may come before the window is moved. */
const MARGIN = 500_000;

export interface FeedList {
  rows: Rows | undefined;
  offsets: Float64Array;
  /** The height of the spacer, and how far down it the rows in the page start. */
  height: number;
  top: number;
  /** The rows in the DOM, first to last inclusive. */
  first: number;
  last: number;
  pinned: Thought[];
  /** Registers a row's element, so that its real height is measured. */
  measure: (index: number) => (element: HTMLElement | null) => void;
  /** Scrolls so that a row is at the top of the window. */
  jumpTo: (index: number) => void;
  /** How far the window is scrolled into the list, in pixels. */
  position: () => number;
  yearFacts: (year: number) => Promise<YearFacts>;
  /**
   * How many days have changes that are not on the page yet, because putting them there
   * would move what is being read; and the way to put them there.
   */
  waiting: number;
  show: () => void;
  /**
   * Says that the owner is changing a thought on this page (throwing it away, editing it,
   * taking it back): the rows that follow are theirs, and are shown as they come.
   */
  own: () => void;
  /**
   * Puts the row of a thought just written here at the top of its day, at once, when the
   * day is already in the feed. (A first thought of a day waits the moment the worker takes,
   * and is then shown as it comes.)
   */
  wroteHere: (day: number, height: number) => void;
}

export interface FeedOptions {
  /**
   * Called when new rows are on the page, with the days whose thoughts changed (null: any of
   * them), whether the change is the owner's own, and how many thoughts a day now has.
   */
  onChange?: (days: number[] | null) => void;
  /**
   * Asked about days in the window whose thoughts changed: whether the thoughts drawn there
   * are still what they were (more may have come in after them). The rows say only how many
   * thoughts a day has, not which.
   */
  unmoved?: (days: number[]) => Promise<boolean>;
}

type RowsMessage = Extract<FromWorker, { type: "rows" }>;

/** The first row of each day, by the day's number. */
function daysOf(rows: Rows): Map<number, number> {
  const where = new Map<number, number>();
  for (let i = 0; i < rows.kinds.length; i++)
    if (rows.kinds[i] === DAY) where.set(rows.values[i] as number, i);
  return where;
}

export function useFeed(
  source: FeedSource | undefined,
  list: RefObject<HTMLElement | null>,
  options: FeedOptions = {},
): FeedList {
  const [waiting, setWaiting] = useState(0);
  const onChange = useRef(options.onChange);
  const unmoved = useRef(options.unmoved);
  useEffect(() => {
    onChange.current = options.onChange;
    unmoved.current = options.unmoved;
  });
  const [rows, setRows] = useState<Rows>();
  const [pinned, setPinned] = useState<Thought[]>([]);
  const [range, setRange] = useState({ first: 0, last: -1 });
  const [, redraw] = useState(0);
  const state = useRef({
    heights: new Float32Array(0) as Float32Array,
    offsets: new Float64Array(1) as Float64Array,
    measured: new Uint8Array(0),
    width: 0,
    worker: undefined as Worker | undefined,
    waiting: new Map<number, (facts: YearFacts) => void>(),
    elements: new Map<Element, number>(),
    observer: undefined as ResizeObserver | undefined,
    frame: 0,
    /** The first row in the page, as last rendered. */
    first: 0,
    /** How far down the feed the top of the spacer is. Zero unless the feed is taller than it. */
    base: 0,
    /** The row at the top of the window, and where it was when last looked at. */
    anchor: undefined as { row: Element; top: number; scrolled: number } | undefined,
    /** The row last jumped to, until it has been drawn and put at the top of the window. */
    target: undefined as number | undefined,
    /** The rows last chosen for the page. */
    shown: { first: 0, last: -1 },
    /** The rows on the page, and which set of the worker's they are. */
    rows: undefined as Rows | undefined,
    edition: 0,
    /** Rows that have arrived and are not on the page yet. */
    held: undefined as RowsMessage | undefined,
    /** Until when a change is taken to be the owner's own. */
    ownUntil: 0,
    /**
     * A day written on here that the feed did not have yet, and until when its rows are
     * waited for. The worker's next rows naming that day are this page's own writing, however
     * long a slow machine takes to send them (a second and a half was not always enough).
     */
    owed: undefined as { day: number; until: number } | undefined,
    /** New rows have been taken and are about to be drawn. */
    adopted: false,
  });

  /** How far the window is scrolled into the feed. */
  const position = useCallback(
    () => state.current.base - (list.current?.getBoundingClientRect().top ?? 0),
    [list],
  );

  /** Writes the spacer's height and the rows' place straight to the page. */
  const place = useCallback(() => {
    const s = state.current;
    const spacer = list.current;
    if (!spacer) return;
    spacer.style.height = `${Math.min(TALLEST, s.offsets[s.offsets.length - 1] as number)}px`;
    const shown = spacer.firstElementChild as HTMLElement | null;
    if (shown) shown.style.transform = `translateY(${(s.offsets[s.first] as number) - s.base}px)`;
  }, [list]);

  /**
   * Moves the spacer along a feed that is taller than it, so that `y` is in its middle, and
   * scrolls by as much the other way: nothing on screen moves.
   */
  const rebase = useCallback(
    (y: number) => {
      const s = state.current;
      const total = s.offsets[s.offsets.length - 1] as number;
      const base = Math.max(0, Math.min(total - TALLEST, Math.round(y - TALLEST / 2)));
      if (total <= TALLEST || base === s.base) return;
      const moved = s.base - base;
      s.base = base;
      place();
      scrollBy(0, moved);
      redraw((n) => n + 1);
    },
    [place],
  );

  /** The element of a row, if it is in the page. */
  const elementOf = useCallback((index: number) => {
    for (const [row, at] of state.current.elements) if (at === index && row.isConnected) return row;
    return undefined;
  }, []);

  /** Notes the first row that reaches into the window, and where it is. */
  const mark = useCallback(() => {
    const s = state.current;
    let found: Element | undefined;
    let at = Infinity;
    for (const [row, index] of s.elements) {
      if (index < at && row.isConnected && row.getBoundingClientRect().bottom > 0)
        [found, at] = [row, index];
    }
    s.anchor = found && { row: found, top: found.getBoundingClientRect().top, scrolled: scrollY };
  }, []);

  /**
   * Puts the noted row back where it was, by scrolling by however far it has been moved. A
   * row moves when one above it turns out taller or shorter than was thought, whether that
   * row is in the page or not; scrolling by the same distance leaves the screen as it was.
   */
  const hold = useCallback(() => {
    const anchor = state.current.anchor;
    if (anchor?.row.isConnected) {
      const moved =
        anchor.row.getBoundingClientRect().top - (anchor.top - (scrollY - anchor.scrolled));
      if (Math.abs(moved) >= 1) scrollBy(0, Math.round(moved));
    }
    mark();
  }, [mark]);

  const look = useCallback(() => {
    const s = state.current;
    if (s.heights.length === 0) return;
    const y = position();
    const into = y - s.base;
    const total = s.offsets[s.offsets.length - 1] as number;
    if ((into < MARGIN && s.base > 0) || (into > TALLEST - MARGIN && s.base < total - TALLEST))
      rebase(y);
    // After a jump nothing of the old rows is of use. The rows in the window are drawn first
    // and the ones around it a frame later, so that no one frame draws them all.
    const near = rowAt(s.offsets, Math.max(0, y));
    const jumped = near < s.shown.first - 4 || near > s.shown.last + 4;
    const reach = innerHeight * (jumped ? 0.1 : OVERSCAN);
    const first = rowAt(s.offsets, Math.max(0, y - reach));
    const last = rowAt(s.offsets, Math.max(0, y + innerHeight + reach));
    s.shown = { first, last };
    if (jumped) {
      cancelAnimationFrame(s.frame);
      s.frame = requestAnimationFrame(look);
    }
    mark();
    setRange((was) => (was.first === first && was.last === last ? was : { first, last }));
  }, [mark, position, rebase]);

  /**
   * Takes new heights for rows, keeping what is on screen where it is. `seen` says that the
   * heights were measured in the page: the rows have already moved, so the row noted at the
   * last look is the one to hold, and the choice of rows waits for the next frame (a resize
   * observer may not cause more resizing).
   */
  const apply = useCallback(
    (changes: Iterable<readonly [index: number, height: number]>, seen = false) => {
      const s = state.current;
      if (!seen) mark();
      // Before any row of a place just jumped to is in the page, there is no row to hold; the
      // place itself is held instead, by where the feed's arithmetic puts it.
      const at = rowAt(s.offsets, Math.max(0, position()));
      const was = s.offsets[at] as number;
      const unheld = !seen && !s.anchor;
      let changed = false;
      for (const [index, measured] of changes) {
        // Whole pixels, as every row's own height is.
        const height = Math.round(measured);
        if (Math.abs(height - (s.heights[index] as number)) < 0.5) continue;
        s.heights[index] = height;
        changed = true;
      }
      if (changed) {
        s.offsets = offsetsOf(s.heights);
        // The spacer and the rows' place are written straight to the page, and the scroll
        // position with them: a frame between would show the feed jump and come back. React
        // is told afterwards and renders the same values.
        place();
        if (unheld) scrollBy(0, (s.offsets[at] as number) - was);
      }
      // A row that was jumped to is put exactly at the top of the window once it is drawn:
      // the rows drawn above it may not be the height they were thought to be.
      const landed = seen && s.target !== undefined && elementOf(s.target);
      if (landed) {
        scrollBy(0, Math.round(landed.getBoundingClientRect().top));
        s.target = undefined;
        mark();
      } else {
        hold();
      }
      if (!changed) return;
      redraw((n) => n + 1);
      if (seen) {
        cancelAnimationFrame(s.frame);
        s.frame = requestAnimationFrame(look);
      } else {
        look();
      }
    },
    [elementOf, hold, look, mark, place, position],
  );

  /** Puts a set of rows on the page, keeping what is on screen where it is. */
  const adopt = useCallback(
    (data: RowsMessage) => {
      const s = state.current;
      const [old, fresh] = [s.rows, data.rows];
      const measured = new Uint8Array(fresh.heights.length);
      if (old && old.kinds.length > 0) {
        const [was, now] = [daysOf(old), daysOf(fresh)];
        // What the page has measured of a day that has not changed is truer than the worker's figure.
        const changed = data.changed === null ? null : new Set(data.changed ?? []);
        if (changed) {
          for (const [day, to] of now) {
            const from = was.get(day);
            const n = fresh.counts[to] as number;
            if (from === undefined || changed.has(day) || old.counts[from] !== n) continue;
            for (let k = 0; k <= n; k++) {
              if (!s.measured[from + k]) continue;
              fresh.heights[to + k] = s.heights[from + k] as number;
              measured[to + k] = 1;
            }
          }
        }
      }
      // The row at the top of the window is noted, and once the new rows are drawn the page
      // is scrolled by however far it has moved (see the effect below). With the top of the
      // feed in the window there is nothing to hold: what comes in pushes the rest down, as
      // writing does.
      if (position() > 0) mark();
      else s.anchor = undefined;
      s.adopted = true;
      s.rows = fresh;
      s.edition = data.edition;
      s.heights = fresh.heights;
      s.offsets = offsetsOf(s.heights);
      s.measured = measured;
      s.held = undefined;
      setWaiting(0);
      // The very first rows are drawn as a transition: there is nothing on the page for them
      // to disagree with, and React may then draw them a few milliseconds at a time. Drawn
      // in one go they were a single task of fifty to seventy milliseconds on a slow machine,
      // just after the page had loaded (ARCHITECTURE.md § Outside programs).
      const first = !old || old.kinds.length === 0;
      const draw = () => {
        setRows(fresh);
        setPinned(data.pinned);
        if (first) look();
      };
      if (first) startTransition(draw);
      else draw();
      // Everything was counted again (no days are named): if there are fewer thoughts than
      // there were, one has gone for good somewhere and what was read of the days is stale.
      // (A first sync counts again at every page, and only ever adds: nothing is read again.)
      const fewer =
        old !== undefined && data.changed === null && thoughtsIn(fresh) < thoughtsIn(old);
      onChange.current?.(old && !fewer ? (data.changed ?? []) : null);
      if (!first) look();
    },
    [look, mark, position],
  );

  /**
   * New rows from the worker. They go on the page at once unless that would move what the
   * owner is looking at: then they wait, and the page says that there is something to show.
   */
  const take = useCallback(
    (data: RowsMessage) => {
      const s = state.current;
      const old = s.rows;
      // Changes that waited are still changes when newer rows arrive.
      const held = s.held;
      if (held) {
        data.changed =
          held.changed === null || data.changed === null
            ? null
            : [...new Set([...(held.changed ?? []), ...(data.changed ?? [])])];
      }
      const hold = () => {
        s.held = data;
        setWaiting(Math.max(1, data.changed?.length ?? 1));
      };
      const owed = s.owed;
      const mine =
        owed !== undefined &&
        Date.now() < owed.until &&
        (data.changed === null || data.changed === undefined || data.changed.includes(owed.day));
      if (mine) s.owed = undefined;
      if (!old || old.kinds.length === 0 || mine || Date.now() < s.ownUntil) return adopt(data);
      const moved = wouldMove(old, data, s.offsets, position());
      if (moved === false) return adopt(data);
      if (moved === true || !unmoved.current) return hold();
      // The rows in the window are the same rows; whether they are the same thoughts is asked.
      s.held = data;
      void unmoved.current(moved).then((same) => {
        // Newer rows may have come meanwhile: they will ask for themselves.
        if (s.held !== data) return;
        if (same) adopt(data);
        else hold();
      });
    },
    [adopt, position],
  );

  const show = useCallback(() => {
    const held = state.current.held;
    if (held) adopt(held);
  }, [adopt]);
  const own = useCallback(() => {
    state.current.ownUntil = Date.now() + 1500;
  }, []);
  const wroteHere = useCallback(
    (day: number, height: number) => {
      const s = state.current;
      const old = s.rows;
      const at = old && daysOf(old).get(day);
      if (!old || at === undefined) {
        // The day is not in the feed yet. Its heading, and whatever rule belongs above the
        // day before, are the worker's to make; what it sends next is this thought's.
        s.ownUntil = Date.now() + 1500;
        s.owed = { day, until: Date.now() + 30_000 };
        return;
      }
      const n = old.kinds.length;
      const insert = <T extends Uint8Array | Int32Array | Uint16Array | Float32Array>(
        from: T,
        value: number,
      ): T => {
        const to = new (from.constructor as new (length: number) => T)(n + 1);
        to.set(from.subarray(0, at + 1));
        to[at + 1] = value;
        to.set(from.subarray(at + 1), at + 2);
        return to;
      };
      const fresh: Rows = {
        kinds: insert(old.kinds, THOUGHT),
        values: insert(old.values, day),
        counts: insert(old.counts, 0),
        heights: insert(s.heights, Math.round(height)),
      };
      // The day has one more thought, and each of its others is one further from its top.
      const count = (old.counts[at] as number) + 1;
      fresh.counts[at] = count;
      for (let k = 2; k <= count; k++) fresh.counts[at + k] = k - 1;
      const measured = new Uint8Array(n + 1);
      measured.set(s.measured.subarray(0, at + 1));
      measured.set(s.measured.subarray(at + 1), at + 2);
      s.rows = fresh;
      s.heights = fresh.heights;
      s.offsets = offsetsOf(s.heights);
      s.measured = measured;
      // Heights the worker worked out for the rows as they were no longer fit.
      s.edition = -1;
      s.anchor = undefined;
      setRows(fresh);
      place();
      look();
    },
    [look, place],
  );

  useEffect(() => {
    if (!source) return;
    const s = state.current;
    let stop = () => {};
    // The worker starts once the page has loaded, and not before: the cursor comes first.
    const start = () => {
      const worker = new Worker("/workers/feed.js");
      s.worker = worker;
      s.width = list.current?.clientWidth ?? innerWidth;
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === "rows") {
          take(data);
        } else if (data.type === "heights") {
          if (data.width !== s.width || data.edition !== s.edition) return;
          const fresh: [number, number][] = [];
          data.heights.forEach((height, i) => {
            if (!s.measured[data.from + i]) fresh.push([data.from + i, height]);
          });
          apply(fresh);
        } else {
          s.waiting.get(data.facts.year)?.(data.facts);
          s.waiting.delete(data.facts.year);
        }
      };
      worker.postMessage({ type: "open", source, width: s.width } satisfies ToWorker);

      s.observer = new ResizeObserver((entries) => {
        const seen: [number, number][] = [];
        for (const entry of entries) {
          const index = s.elements.get(entry.target);
          const height = entry.borderBoxSize[0]?.blockSize ?? 0;
          if (index === undefined || height === 0) continue;
          s.measured[index] = 1;
          seen.push([index, height]);
        }
        apply(seen, true);
      });

      const onScroll = () => {
        cancelAnimationFrame(s.frame);
        s.frame = requestAnimationFrame(look);
      };
      const onResize = () => {
        const width = list.current?.clientWidth ?? innerWidth;
        if (width !== s.width) {
          s.width = width;
          s.measured.fill(0);
          worker.postMessage({ type: "width", width } satisfies ToWorker);
        }
        onScroll();
      };
      addEventListener("scroll", onScroll, { passive: true });
      addEventListener("resize", onResize);
      stop = () => {
        removeEventListener("scroll", onScroll);
        removeEventListener("resize", onResize);
        cancelAnimationFrame(s.frame);
        s.observer?.disconnect();
        s.elements.clear();
        worker.terminate();
      };
    };
    const never = atRest(start);
    return () => {
      never();
      stop();
    };
  }, [source, list, look, apply, take]);

  // New rows are in the page: they are put where their heights say, and the row that was at
  // the top of the window is put back where it was, before anything is painted.
  useLayoutEffect(() => {
    const s = state.current;
    if (!s.adopted) return;
    s.adopted = false;
    place();
    // The rows that stayed in the page are measured again here: the heights that came with
    // the new rows are the worker's, and nothing will say a row's size has changed when it
    // has not. A row that leaves the page with the wrong height makes everything jump.
    const seen: [number, number][] = [];
    for (const [element, index] of s.elements) {
      if (!element.isConnected) continue;
      s.measured[index] = 1;
      seen.push([index, element.getBoundingClientRect().height]);
    }
    apply(seen, true);
  }, [rows, range, place, apply]);

  // Rows that have left the DOM are no longer watched.
  useLayoutEffect(() => {
    const s = state.current;
    s.first = range.first;
    for (const [element, index] of s.elements) {
      if (index < range.first || index > range.last || !element.isConnected) {
        s.observer?.unobserve(element);
        s.elements.delete(element);
      }
    }
  }, [range]);

  // One function per row, the same each time, so that a row is not drawn again for its ref.
  const refs = useRef(new Map<number, (element: HTMLElement | null) => void>());
  const measure = useCallback((index: number) => {
    let ref = refs.current.get(index);
    if (!ref) {
      ref = (element) => {
        const s = state.current;
        if (!element || s.elements.get(element) === index) return;
        s.elements.set(element, index);
        s.observer?.observe(element);
      };
      refs.current.set(index, ref);
      if (refs.current.size > 4000) refs.current.clear();
    }
    return ref;
  }, []);

  const jumpTo = useCallback(
    (index: number) => {
      const s = state.current;
      const here = elementOf(index);
      if (here) {
        // Already drawn: it is where it is, whatever the arithmetic says.
        s.target = undefined;
        scrollBy(0, Math.round(here.getBoundingClientRect().top));
        return;
      }
      const target = s.offsets[index] ?? 0;
      s.target = index;
      rebase(target);
      const top = (list.current?.getBoundingClientRect().top ?? 0) + scrollY;
      scrollTo(0, top + target - s.base);
    },
    [elementOf, list, rebase],
  );

  const yearFacts = useCallback(
    (year: number) =>
      new Promise<YearFacts>((resolve) => {
        state.current.waiting.set(year, resolve);
        state.current.worker?.postMessage({ type: "year", year } satisfies ToWorker);
      }),
    [],
  );

  return {
    rows,
    offsets: state.current.offsets,
    height: Math.min(TALLEST, state.current.offsets[state.current.offsets.length - 1] ?? 0),
    top: (state.current.offsets[range.first] ?? 0) - state.current.base,
    first: range.first,
    last: range.last,
    pinned,
    measure,
    jumpTo,
    position,
    yearFacts,
    waiting,
    show,
    own,
    wroteHere,
  };
}

/** Where a row of the old set is in the new one: by its day, or by the day after it for a rule between days. */
function sameRow(
  old: Rows,
  fresh: Rows,
  at: number,
  was: Map<number, number>,
  now: Map<number, number>,
): number | undefined {
  for (let i = at; i < old.kinds.length; i++) {
    const kind = old.kinds[i];
    if (kind !== DAY && kind !== THOUGHT) continue;
    const day = now.get(old.values[i] as number);
    if (day === undefined) continue;
    // A rule or a title page just above a day stays just above it.
    if (i !== at) return Math.max(0, day - (i - at));
    const within =
      kind === THOUGHT
        ? 1 + Math.min(old.counts[i] as number, (fresh.counts[day] as number) - 1)
        : 0;
    return day + within;
  }
  return was.size === 0 ? 0 : undefined;
}

/** How many thoughts a set of rows has. */
function thoughtsIn(rows: Rows): number {
  let count = 0;
  for (let i = 0; i < rows.kinds.length; i++) if (rows.kinds[i] === THOUGHT) count++;
  return count;
}

/**
 * Whether putting new rows on the page would move something in the window: a row there is
 * not the row it was, or, with the top of the feed in the window, something has come in
 * above. When the rows are the same rows but some of their days have changed thoughts, those
 * days are given instead, for whoever knows the thoughts to say.
 */
function wouldMove(
  old: Rows,
  data: RowsMessage,
  offsets: Float64Array,
  y: number,
): boolean | number[] {
  const fresh = data.rows;
  const [was, now] = [daysOf(old), daysOf(fresh)];
  const first = rowAt(offsets, Math.max(0, y));
  const last = Math.min(old.kinds.length - 1, rowAt(offsets, Math.max(0, y + innerHeight)));
  const to = sameRow(old, fresh, first, was, now);
  if (to === undefined || (y <= 0 && to !== first)) return true;
  const changed = new Set(data.changed ?? []);
  const unsure = new Set<number>();
  for (let k = 0; first + k <= last; k++) {
    const [a, b] = [first + k, to + k];
    const kind = old.kinds[a];
    if (kind !== fresh.kinds[b] || old.values[a] !== fresh.values[b]) return true;
    // A day's heading looks the same however many thoughts the day has.
    if (kind !== DAY && old.counts[a] !== fresh.counts[b]) return true;
    if ((kind === DAY || kind === THOUGHT) && changed.has(old.values[a] as number))
      unsure.add(old.values[a] as number);
  }
  return unsure.size > 0 ? [...unsure] : false;
}
