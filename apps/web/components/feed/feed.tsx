"use client";

// The feed: the composer, the pinned strip, and the whole archive as one endless page, newest
// first. Only the days near the window are in the DOM (see use-feed).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hash } from "@feed/paper";
import { type Thought } from "@feed/shared";
import {
  archive as archiveSpec,
  generateDay,
  type ArchiveName,
  type ArchiveSpec,
} from "@feed/shared/seed";
import { dateOfDay, dayNumber } from "@feed/shared/time";
import { journal as openJournal } from "@/lib/client/journal";
import { findThought, today } from "@/lib/demo/archive";
import { thoughtHeight } from "@/lib/feed/layout";
import { type FeedSource } from "@/lib/feed/protocol";
import { DAY, GAP, MONTH, rowOfDay, THOUGHT, YEAR } from "@/lib/feed/rows";
import { underSky } from "@/lib/journal/sky";
import { toThought } from "@/lib/journal/thought";
import { answerLine, learnAnswers } from "@/lib/client/answers";
import { learnPrompts, promptLine } from "@/lib/client/prompts";
import { placeNames, refreshPlaceNames } from "@/lib/client/place-names";
import { stampDate } from "@/lib/demo/words";
import { Composer } from "./composer";
import { DemoTools } from "./composer-tools";
import { Scrubber } from "./scrubber";
import { DayHeader, MonthRule, prepare, QuietGap, ThoughtEntry } from "./thought";
import { useFeed } from "./use-feed";
import { useNight } from "./use-night";
import { YearTitle } from "./year-title";

// Fetched after the feed is drawn: neither is there until the archive has been read anyway.
const Drawn = lazy(() => import("./drawn").then((m) => ({ default: m.Drawn })));
const Calendar = lazy(() => import("./calendar").then((m) => ({ default: m.Calendar })));

const NONE: Thought[] = [];
/** The journal's sketches are the owner's own drawings, read from the device. */
const drawSketch = (id: string) => (
  // The room the drawing has while it is read, so the row measures the same before and after.
  <Suspense fallback={<div className="sketch-art sketch-drawn" />}>
    <Drawn id={id} />
  </Suspense>
);
const preventDefault = (event: Event) => event.preventDefault();

const firstWords = (text: string) => {
  const line = text.split("\n")[0] ?? "";
  return line.length > 60 ? `${line.slice(0, 58).trimEnd()}…` : line;
};

/** What the journal's page gives the feed when the thoughts are the device's own. */
export interface JournalFeed {
  /** The thought the owner has just stamped: it is pressed onto the page. */
  fresh?: Thought;
  /** Changes that wait to be shown, and the way to show them. */
  onWaiting: (count: number, show: () => void) => void;
  /** Counts up each time the owner changes a thought on this page, just before the change is made. */
  changing: number;
  /** A thought was tapped: it is opened on its own. */
  onOpen: (id: string) => void;
  /** A thought was swiped away to the left. */
  onThrowAway: (id: string) => void;
}

/** Where the feed was, so that an app opened again within the hour is where it was left. */
const PLACE_KEY = "fd-place";
const PLACE_FOR_MS = 3_600_000;
interface Place {
  /** The thought at the top of the window, its day, and how far from the top of the window it was. */
  id: string;
  day: number;
  top: number;
  time: number;
}

/**
 * The feed. Without `journal` it is the demo: an invented archive made in the browser, with
 * its own composer. With it, the thoughts are read from the device's store, and the composer
 * belongs to the page around it.
 */
export function Feed({
  night: forced,
  draft,
  journal,
}: {
  night?: boolean;
  draft?: string;
  journal?: JournalFeed;
}) {
  const night = useNight(forced);
  const list = useRef<HTMLDivElement>(null);
  // Which archive, and its last day, are read in the browser: the page itself is the same for all.
  const [source, setSource] = useState<{ name: ArchiveName; spec: ArchiveSpec }>();
  useEffect(() => {
    if (journal) return;
    const asked = new URLSearchParams(location.search).get("archive");
    const name: ArchiveName = asked === "large" || asked === "small" ? asked : "demo";
    setSource({ name, spec: archiveSpec(name, today()) });
    // Whether this is the journal does not change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const from = useMemo<FeedSource | undefined>(
    () =>
      journal
        ? { kind: "journal" }
        : source && { kind: "demo", archive: source.name, end: source.spec.end },
    // As above: only the demo's archive is ever chosen after the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source],
  );

  // The thoughts of the days near the window, newest first, read once per day.
  // (The journal's days are read by the piece: a place in a day's list is empty until read.)
  const days = useRef(new Map<number, (Thought | undefined)[]>());
  const asked = useRef(new Set<number>());
  /** The first row drawn when last looked at, to tell which way the feed is moving. */
  const lastFirst = useRef(0);
  const [, drawn] = useState(0);
  /** Days whose thoughts have changed since they were read: drawn as they were until read again. */
  const stale = useRef(new Set<number>());
  const deckRead = useRef(false);
  /** Counts up each time days are marked stale, and when each day last was: a read begun before that is of the old thoughts. */
  const marks = useRef({ count: 0, at: new Map<number, number>() });
  const markStale = (day: number) => {
    stale.current.add(day);
    marks.current.at.set(day, marks.current.count);
  };
  const feed = useFeed(from, list, {
    onChange: (changed) => {
      if (!journal) return;
      marks.current.count++;
      for (const day of changed ?? days.current.keys()) markStale(day);
      drawn((n) => n + 1);
    },
    // Whether the thoughts drawn for these days are still there, the same and in the same
    // places: read again from the device, a few rows each.
    unmoved: async (changed) => {
      const store = await openJournal();
      for (const day of changed) {
        const shown = days.current.get(day);
        if (!shown) continue;
        const places = Object.keys(shown).map(Number);
        if (places.length === 0) continue;
        const from = Math.min(...places);
        const names = await placeNames();
        const now = (await store.slice(dateOfDay(day), from, Math.max(...places) - from + 1)).map(
          (row) => underSky(toThought(row, names)),
        );
        for (const at of places) {
          const [was, is] = [shown[at] as Thought, now[at - from]];
          if (is?.id !== was.id || is.body !== was.body || is.editConflict !== was.editConflict)
            return false;
        }
        // The same, so what was read can be what is drawn, with no moment of blank between.
        const fresh: (Thought | undefined)[] = [];
        now.forEach((thought, i) => (fresh[from + i] = thought));
        days.current.set(day, fresh);
        stale.current.delete(day);
      }
      return true;
    },
  });
  /** Counts up when a place is renamed or forgotten: the days in the window are read again. */
  const [renamed, setRenamed] = useState(0);
  // A place renamed or forgotten: no thought has changed and no row has moved, but the
  // thoughts drawn are read again, with the names as they now are.
  useEffect(() => {
    if (!journal) return;
    let stop: (() => void) | undefined;
    let wanted = true;
    void openJournal().then((store) => {
      if (!wanted) return;
      stop = store.onPlaces(
        () =>
          void refreshPlaceNames().then(() => {
            marks.current.count++;
            for (const day of days.current.keys()) markStale(day);
            setRenamed((n) => n + 1);
          }),
      );
    });
    return () => {
      wanted = false;
      stop?.();
    };
    // Only whether this is the journal matters, and that does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journal !== undefined]);
  const [mine, setMine] = useState<Thought[]>([]);
  const [turned, setTurned] = useState<number>();

  const { waiting, show, own } = feed;
  const changing = journal?.changing;
  useEffect(() => {
    if (changing) own();
  }, [changing, own]);
  // What the owner has just stamped is on its page at once, without the page being read again.
  const stamped = journal?.fresh;
  const { wroteHere } = feed;
  useEffect(() => {
    if (!stamped) return;
    const day = dayNumber(stamped.localDate);
    const before = days.current.get(day) ?? [];
    if (before[0]?.id === stamped.id) return;
    // At the top of its day; each thought drawn there is one place further down.
    const shifted: (Thought | undefined)[] = [underSky(stamped)];
    before.forEach((thought, at) => (shifted[at + 1] = thought));
    days.current.set(day, shifted);
    // Its row is made here and now; the worker's rows, when they come, will say the same.
    wroteHere(
      day,
      thoughtHeight(stamped, hash(stamped.id), list.current?.clientWidth ?? innerWidth),
    );
  }, [stamped, wroteHere]);
  const onWaiting = journal?.onWaiting;
  useEffect(() => onWaiting?.(waiting, show), [onWaiting, waiting, show]);

  const stampThought = useCallback((body: string) => {
    const now = Date.now();
    const time = now.toString(16).padStart(12, "0");
    const id = `${time.slice(0, 8)}-${time.slice(8)}-7000-8000-${String(now % 1e12).padStart(12, "0")}`;
    const thought: Thought = {
      id,
      body,
      writtenAt: now,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      localDate: today(),
      lat: null,
      lng: null,
      place: "Ichijoji, Kyoto",
      sketchId: null,
      replyTo: null,
      pinned: false,
      source: "app",
      revision: 1,
    };
    setMine((before) => [thought, ...before]);
  }, []);

  const { rows, offsets, first, last } = feed;
  const openYear = useCallback(
    (index: number) => {
      setTurned(rows?.kinds[index] === YEAR ? index : undefined);
      feed.jumpTo(index);
    },
    [feed, rows],
  );

  useEffect(() => days.current.clear(), [source]);
  /**
   * Reads thoughts from the device's store: for each day, the places in it that are wanted.
   * The page is drawn again when they are in. A day whose thoughts changed keeps what is
   * drawn of it until it has been read again.
   */
  const read = useCallback(async (wanted: Map<number, [from: number, to: number]>) => {
    const jobs: [day: number, from: number, to: number][] = [];
    for (const [day, [from, to]] of wanted) {
      if (asked.current.has(day)) continue;
      const have = days.current.get(day);
      let missing = stale.current.has(day) || !have;
      for (let at = from; !missing && at <= to; at++) missing = have?.[at] === undefined;
      if (missing) jobs.push([day, from, to]);
    }
    if (jobs.length === 0) return;
    for (const [day] of jobs) asked.current.add(day);
    const began = marks.current.count;
    let again = false;
    const store = await openJournal();
    const names = await placeNames();
    await Promise.all(
      jobs.map(async ([day, from, to]) => {
        const rowsOfDay = await store.slice(dateOfDay(day), from, to - from + 1);
        // What each thought that answers an earlier one is answering, before it is drawn.
        await learnAnswers(rowsOfDay.map((row) => row.reply_to));
        // And the words of the card each was written under, the first time one is met.
        if (!deckRead.current && rowsOfDay.some((row) => row.prompt_id)) {
          deckRead.current = true;
          await learnPrompts();
        }
        if (!asked.current.delete(day)) return;
        // A day that changed while this was being read: what was read may be the thoughts as
        // they were. It stays marked, and is read once more.
        if ((marks.current.at.get(day) ?? 0) > began) {
          again = true;
          return;
        }
        // Read afresh, a day starts afresh: what was drawn of it before may not be there now.
        const list = stale.current.delete(day) ? [] : (days.current.get(day) ?? []);
        rowsOfDay.forEach((row, i) => (list[from + i] = underSky(toThought(row, names))));
        days.current.set(day, list);
      }),
    );
    if (days.current.size > 400)
      for (const day of [...days.current.keys()].slice(0, 100)) days.current.delete(day);
    drawn((n) => n + 1);
    if (again) void readAgain.current(wanted);
  }, []);
  const readAgain = useRef(read);
  useEffect(() => {
    readAgain.current = read;
  }, [read]);
  const thoughtsOf = (day: number): (Thought | undefined)[] | undefined => {
    let thoughts = days.current.get(day);
    if (!thoughts && source) {
      thoughts = generateDay(source.spec, dateOfDay(day)).reverse();
      days.current.set(day, thoughts);
      if (days.current.size > 120) days.current.delete(days.current.keys().next().value as number);
    }
    return thoughts;
  };
  // The journal's days are read as they come near the window, and a little before.
  useEffect(() => {
    if (!journal || !rows) return;
    const wanted = new Map<number, [number, number]>();
    // Further ahead of the way the feed is moving than behind it: a fling covers a dozen
    // screens a second, and what it reaches must already be there.
    const down = first >= lastFirst.current;
    lastFirst.current = first;
    const [back, ahead] = down ? [30, 140] : [140, 30];
    for (
      let i = Math.max(0, first - back);
      i <= Math.min(rows.kinds.length - 1, last + ahead);
      i++
    ) {
      if (rows.kinds[i] !== THOUGHT) continue;
      const [day, at] = [rows.values[i] as number, rows.counts[i] as number];
      const span = wanted.get(day);
      if (span) span[1] = at;
      else wanted.set(day, [at, at]);
    }
    void read(wanted);
    // `journal` is the same for as long as the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, first, last, read, renamed]);

  // What is about to scroll into view is drawn while the page is idle (spec 03).
  useEffect(() => {
    if (!rows || (!source && !journal)) return;
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 60));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const task = idle(() => {
      for (const i of [...Array(16).keys()].flatMap((k) => [last + 1 + k, first - 1 - k])) {
        if (rows.kinds[i] !== THOUGHT) continue;
        const thought = thoughtsOf(rows.values[i] as number)?.[rows.counts[i] as number];
        if (thought) prepare(thought, journal !== undefined);
      }
    });
    return () => cancel(task);
    // `thoughtsOf` reads through a ref and is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, source, first, last, journal]);

  // Where the journal's feed is, noted a moment after it stops moving: the thought at the
  // top of the window, and where in the window it is.
  const position = feed.position;
  useEffect(() => {
    if (!journal || !rows) return;
    let timer: ReturnType<typeof setTimeout>;
    const note = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          if (position() <= 0) return localStorage.removeItem(PLACE_KEY);
          const top = [
            ...(list.current?.querySelectorAll<HTMLElement>("li.thought[data-thought]") ?? []),
          ].find((row) => row.getBoundingClientRect().bottom > 0);
          if (!top) return;
          const place: Place = {
            id: top.dataset.thought as string,
            day: dayNumber(top.dataset.day as string),
            top: Math.round(top.getBoundingClientRect().top),
            time: Date.now(),
          };
          localStorage.setItem(PLACE_KEY, JSON.stringify(place));
        } catch {
          // Storage that cannot be written: the feed opens at today, as it would anyway.
        }
      }, 250);
    };
    addEventListener("scroll", note, { passive: true });
    return () => {
      clearTimeout(timer);
      removeEventListener("scroll", note);
    };
    // `journal` is the same for as long as the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, position]);
  // And put back there, once, when the rows first arrive: the feed jumps to the thought's
  // day, and when the thought itself has been drawn it is put where it was in the window.
  const restored = useRef(false);
  const jumpTo = feed.jumpTo;
  useEffect(() => {
    if (!journal || !rows || rows.kinds.length === 0 || restored.current) return;
    restored.current = true;
    let frame = 0;
    try {
      // Sent here from a doorway to see a day (spec 11): that day, whatever was left open.
      const asked = sessionStorage.getItem("fd-jump");
      if (asked) {
        sessionStorage.removeItem("fd-jump");
        const heading = rowOfDay(rows, dayNumber(asked));
        if (heading < 0) return;
        jumpTo(heading);
        // Heights that far back may still be rough: the day's first thought is brought to
        // the top of the window until it stays there.
        let [tries, settled] = [0, 0];
        const arrive = () => {
          const row = list.current?.querySelector<HTMLElement>(`li.thought[data-day="${asked}"]`);
          // Not drawn: something has taken the page elsewhere meanwhile (a browser brings a
          // field it focuses into view). Gone to again.
          if (!row && tries % 10 === 9) jumpTo(heading);
          const off = row ? Math.round(row.getBoundingClientRect().top) - 120 : undefined;
          if (off !== undefined && Math.abs(off) > 1) scrollBy(0, off);
          settled = off !== undefined && Math.abs(off) <= 1 ? settled + 1 : 0;
          // Held for a third of a second before it is let go, and tried for five: on a slow
          // start the page is still being pulled about a second or two in.
          if (settled < 20 && ++tries < 300) frame = requestAnimationFrame(arrive);
        };
        frame = requestAnimationFrame(arrive);
        // The owner's own scrolling ends it at once.
        const stop = () => cancelAnimationFrame(frame);
        for (const type of ["wheel", "touchstart", "keydown"] as const)
          addEventListener(type, stop, { once: true, passive: true });
        return stop;
      }
      const place = JSON.parse(localStorage.getItem(PLACE_KEY) ?? "null") as Place | null;
      if (!place || Date.now() - place.time > PLACE_FOR_MS) return;
      const heading = rowOfDay(rows, place.day);
      if (heading < 0 || rows.values[heading] !== place.day) return;
      jumpTo(heading);
      let tries = 0;
      let settled = 0;
      const settle = () => {
        const row = list.current?.querySelector<HTMLElement>(
          `li.thought[data-thought="${place.id}"]`,
        );
        const off = row ? Math.round(row.getBoundingClientRect().top) - place.top : undefined;
        if (off !== undefined && Math.abs(off) > 1) scrollBy(0, off);
        // Twice in the same place, it has arrived; a thought that is gone is not waited for long.
        settled = off !== undefined && Math.abs(off) <= 1 ? settled + 1 : 0;
        if (settled < 2 && ++tries < 90) frame = requestAnimationFrame(settle);
      };
      frame = requestAnimationFrame(settle);
    } catch {
      // What was kept cannot be read: the feed opens at today.
    }
    return () => cancelAnimationFrame(frame);
    // As above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, jumpTo]);

  // A thought dragged to the left with a finger is thrown away (and can be taken back). The
  // drag moves the thought by `transform` only, written straight to it.
  const drag = useRef<{
    id: string;
    row: HTMLElement;
    x: number;
    y: number;
    by: number;
    live: boolean;
  }>(undefined);
  const dragStart = (event: React.PointerEvent) => {
    if (!journal || event.pointerType === "mouse") return;
    const row = (event.target as HTMLElement).closest<HTMLElement>("li.thought[data-thought]");
    if (row)
      drag.current = {
        id: row.dataset.thought as string,
        row,
        x: event.clientX,
        y: event.clientY,
        by: 0,
        live: false,
      };
  };
  const dragMove = (event: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const [dx, dy] = [event.clientX - d.x, event.clientY - d.y];
    // Sideways, and clearly so: up and down is the feed's own.
    if (!d.live && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.5) d.live = true;
    if (!d.live) return;
    d.by = Math.min(0, dx);
    d.row.style.transform = `translateX(${d.by}px)`;
  };
  const dragEnd = () => {
    const d = drag.current;
    drag.current = undefined;
    if (!d) return;
    d.row.style.transform = "";
    if (!d.live) return;
    // The finger coming up after a drag is not a tap on the thought.
    addEventListener("click", preventDefault, { capture: true, once: true });
    setTimeout(() => removeEventListener("click", preventDefault, { capture: true }), 0);
    if (d.by < -96) journal?.onThrowAway(d.id);
  };

  return (
    <>
      {!journal && <h1 className="visually-hidden">Feed</h1>}
      <div className="markers">
        {/* A journal with nothing in it yet has no dates to jump to. */}
        {rows && rows.kinds.length > 0 && (
          <Suspense>
            <Calendar rows={rows} onChoose={(day) => feed.jumpTo(rowOfDay(rows, day))} />
          </Suspense>
        )}
        {/* After the calendar, which comes later and then sits to its left: nothing is pushed aside. */}
        <button
          type="button"
          className="ribbon"
          aria-label="Back to today"
          onClick={() => scrollTo(0, 0)}
        />
      </div>
      {!journal && <Composer draft={draft} onStamp={stampThought} tools={<DemoTools />} />}
      {mine.length > 0 && (
        <ol className="page just-stamped" aria-label="Just stamped">
          {mine.map((thought, i) => (
            <ThoughtEntry key={thought.id} thought={thought} fresh={i === 0} />
          ))}
        </ol>
      )}
      <section className="pinned" aria-label="Pinned">
        {rows &&
          feed.pinned.map((t) => (
            <button
              key={t.id}
              type="button"
              className="pinned-note stock stock-plain"
              onClick={() =>
                feed.jumpTo(rowOfDay(rows, Math.floor(Date.parse(t.localDate) / 86_400_000)))
              }
            >
              <span
                className="clip-mark"
                style={{ transform: `rotate(${(hash(t.id) % 9) - 4}deg)` }}
              />
              {firstWords(t.body)}
            </button>
          ))}
      </section>
      <div
        ref={list}
        className="days"
        style={{ height: feed.height }}
        onPointerDown={dragStart}
        onPointerMove={dragMove}
        onPointerUp={dragEnd}
        onPointerCancel={dragEnd}
      >
        {rows && (source || journal) && last >= first && (
          <ol className="days-window" style={{ transform: `translateY(${feed.top}px)` }}>
            {Array.from({ length: last - first + 1 }, (_, k) => {
              const i = first + k;
              const value = rows.values[i] as number;
              const kind = rows.kinds[i];
              if (kind === DAY) {
                const date = dateOfDay(value);
                return (
                  <li key={`d${value}`} className="day" ref={feed.measure(i)} data-day={date}>
                    <DayHeader date={date} thoughts={thoughtsOf(value) ?? NONE} night={night} />
                  </li>
                );
              }
              if (kind === THOUGHT) {
                const thought = thoughtsOf(value)?.[rows.counts[i] as number];
                // Not read from the device yet: its room is kept, at the height worked out for it.
                if (!thought) {
                  return (
                    <li
                      key={`w${value}.${rows.counts[i]}`}
                      className="thought-waiting"
                      style={{ height: rows.heights[i] }}
                    />
                  );
                }
                const earlier =
                  thought.replyTo && source ? findThought(source.spec, thought.replyTo) : undefined;
                return (
                  <ThoughtEntry
                    key={thought.id}
                    ref={feed.measure(i)}
                    thought={thought}
                    fresh={thought.id === journal?.fresh?.id}
                    onOpen={journal?.onOpen}
                    sketch={journal && drawSketch}
                    edited={journal !== undefined && thought.revision > 1}
                    prompted={
                      journal && thought.promptId ? promptLine(thought.promptId) : undefined
                    }
                    answering={
                      thought.editConflict
                        ? "edited on two devices: both versions are kept"
                        : earlier
                          ? `${stampDate(earlier.localDate)} — ${firstWords(earlier.body)}`
                          : journal && thought.replyTo
                            ? answerLine(thought.replyTo)
                            : undefined
                    }
                  />
                );
              }
              if (kind === YEAR) {
                return (
                  <li key={`y${value}`} className="year-title" ref={feed.measure(i)}>
                    <YearTitle year={value} facts={feed.yearFacts} turned={turned === i} />
                  </li>
                );
              }
              if (kind === MONTH) {
                const month = `${Math.floor(value / 12)}-${String((value % 12) + 1).padStart(2, "0")}`;
                return <MonthRule key={`m${value}`} month={month} />;
              }
              return kind === GAP ? <QuietGap key={`g${i}`} days={value} /> : null;
            })}
          </ol>
        )}
      </div>
      {rows && rows.kinds.length > 0 && (
        <>
          <Scrubber
            rows={rows}
            offsets={offsets}
            position={feed.position}
            jumpTo={feed.jumpTo}
            openYear={openYear}
          />
        </>
      )}
    </>
  );
}
