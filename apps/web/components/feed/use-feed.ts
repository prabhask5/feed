"use client";

// The feed's list, virtualized. The worker sends the rows of the whole archive and the height
// of each; only the rows near the window are in the DOM, inside a spacer as tall as the whole
// feed. What the browser then measures of a rendered row replaces the worker's figure, and a
// change above the window is taken up by scrolling, so that nothing on screen moves.
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Thought } from "@feed/shared";
import { type ArchiveName } from "@feed/shared/seed";
import { type FromWorker, type ToWorker, type YearFacts } from "@/lib/feed/protocol";
import { offsetsOf, rowAt, type Rows } from "@/lib/feed/rows";

/** How far beyond the window rows are kept, in window heights. */
const OVERSCAN = 1.5;

export interface FeedList {
  rows: Rows | undefined;
  offsets: Float64Array;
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
}

export function useFeed(
  archive: ArchiveName | undefined,
  end: string | undefined,
  list: RefObject<HTMLElement | null>,
): FeedList {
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
  });

  const position = useCallback(() => -(list.current?.getBoundingClientRect().top ?? 0), [list]);

  const look = useCallback(() => {
    const s = state.current;
    if (s.heights.length === 0) return;
    const y = position();
    const reach = innerHeight * OVERSCAN;
    const first = rowAt(s.offsets, Math.max(0, y - reach));
    const last = rowAt(s.offsets, Math.max(0, y + innerHeight + reach));
    setRange((was) => (was.first === first && was.last === last ? was : { first, last }));
  }, [position]);

  /**
   * Takes new heights for rows, keeping what is on screen where it is. `later` leaves the
   * choice of rows to the next frame: a resize observer may not cause more resizing.
   */
  const apply = useCallback(
    (changes: Iterable<readonly [index: number, height: number]>, later = false) => {
      const s = state.current;
      const anchor = rowAt(s.offsets, Math.max(0, position()));
      let above = 0;
      let changed = false;
      for (const [index, measured] of changes) {
        // Whole pixels, so that scrolling by a change above the window is exact.
        const height = Math.round(measured);
        const delta = height - (s.heights[index] as number);
        if (Math.abs(delta) < 0.5) continue;
        s.heights[index] = height;
        if (index < anchor) above += delta;
        changed = true;
      }
      if (!changed) return;
      s.offsets = offsetsOf(s.heights);
      // The spacer, the window's place and the scroll position change together, written
      // straight to the page: a frame between them would show the feed jump and come back.
      // React is told afterwards and renders the same values.
      const spacer = list.current;
      if (spacer) {
        spacer.style.height = `${s.offsets[s.offsets.length - 1]}px`;
        const shown = spacer.firstElementChild as HTMLElement | null;
        if (shown) shown.style.transform = `translateY(${s.offsets[s.first]}px)`;
      }
      if (above !== 0) scrollBy(0, above);
      redraw((n) => n + 1);
      if (later) {
        cancelAnimationFrame(s.frame);
        s.frame = requestAnimationFrame(look);
      } else {
        look();
      }
    },
    [list, look, position],
  );

  useEffect(() => {
    if (!archive || !end) return;
    const s = state.current;
    let stop = () => {};
    // The worker starts once the page has loaded, and not before: the cursor comes first.
    const start = () => {
      const worker = new Worker("/workers/feed.js");
      s.worker = worker;
      s.width = list.current?.clientWidth ?? innerWidth;
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === "rows") {
          s.heights = data.rows.heights;
          s.offsets = offsetsOf(s.heights);
          s.measured = new Uint8Array(s.heights.length);
          setRows(data.rows);
          setPinned(data.pinned);
          look();
        } else if (data.type === "heights") {
          if (data.width !== s.width) return;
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
      worker.postMessage({ type: "open", archive, end, width: s.width } satisfies ToWorker);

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
    if (document.readyState === "complete") start();
    else addEventListener("load", start, { once: true });
    return () => {
      removeEventListener("load", start);
      stop();
    };
  }, [archive, end, list, look, apply]);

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

  const measure = useCallback(
    (index: number) => (element: HTMLElement | null) => {
      const s = state.current;
      if (!element || s.elements.get(element) === index) return;
      s.elements.set(element, index);
      s.observer?.observe(element);
    },
    [],
  );

  const jumpTo = useCallback(
    (index: number) => {
      const top = (list.current?.getBoundingClientRect().top ?? 0) + scrollY;
      scrollTo(0, top + (state.current.offsets[index] ?? 0));
    },
    [list],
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
    first: range.first,
    last: range.last,
    pinned,
    measure,
    jumpTo,
    position,
    yearFacts,
  };
}
