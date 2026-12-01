"use client";

// The feed: the composer, the pinned strip, and the whole archive as one endless page, newest
// first. Only the days near the window are in the DOM (see use-feed).
import { useCallback, useEffect, useRef, useState } from "react";
import { hash } from "@feed/paper";
import { type Thought } from "@feed/shared";
import {
  archive as archiveSpec,
  generateDay,
  type ArchiveName,
  type ArchiveSpec,
} from "@feed/shared/seed";
import { dateOfDay } from "@feed/shared/time";
import { findThought, today } from "@/lib/demo/archive";
import { DAY, GAP, MONTH, rowOfDay, THOUGHT, YEAR } from "@/lib/feed/rows";
import { stampDate } from "@/lib/demo/words";
import { Calendar } from "./calendar";
import { Composer } from "./composer";
import { DemoTools } from "./composer-tools";
import { Scrubber } from "./scrubber";
import { DayHeader, MonthRule, prepare, QuietGap, ThoughtEntry } from "./thought";
import { useFeed } from "./use-feed";
import { useNight } from "./use-night";
import { YearTitle } from "./year-title";

const firstWords = (text: string) => {
  const line = text.split("\n")[0] ?? "";
  return line.length > 60 ? `${line.slice(0, 58).trimEnd()}…` : line;
};

export function Feed({ night: forced, draft }: { night?: boolean; draft?: string }) {
  const night = useNight(forced);
  const list = useRef<HTMLDivElement>(null);
  // Which archive, and its last day, are read in the browser: the page itself is the same for all.
  const [source, setSource] = useState<{ name: ArchiveName; spec: ArchiveSpec }>();
  useEffect(() => {
    const asked = new URLSearchParams(location.search).get("archive");
    const name: ArchiveName = asked === "large" || asked === "small" ? asked : "demo";
    setSource({ name, spec: archiveSpec(name, today()) });
  }, []);

  const feed = useFeed(source?.name, source?.spec.end, list);
  const [mine, setMine] = useState<Thought[]>([]);
  const [turned, setTurned] = useState<number>();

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

  // The thoughts of the days near the window, newest first, read once per day.
  const days = useRef(new Map<number, Thought[]>());
  useEffect(() => days.current.clear(), [source]);
  const thoughtsOf = (day: number): Thought[] => {
    let thoughts = days.current.get(day);
    if (!thoughts && source) {
      thoughts = generateDay(source.spec, dateOfDay(day)).reverse();
      days.current.set(day, thoughts);
      if (days.current.size > 120) days.current.delete(days.current.keys().next().value as number);
    }
    return thoughts ?? [];
  };

  // What is about to scroll into view is drawn while the page is idle (spec 03).
  useEffect(() => {
    if (!rows || !source) return;
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 60));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const task = idle(() => {
      for (const i of [...Array(16).keys()].flatMap((k) => [last + 1 + k, first - 1 - k])) {
        if (rows.kinds[i] !== THOUGHT) continue;
        const thought = thoughtsOf(rows.values[i] as number)[rows.counts[i] as number];
        if (thought) prepare(thought);
      }
    });
    return () => cancel(task);
    // `thoughtsOf` reads through a ref and is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, source, first, last]);

  return (
    <>
      <h1 className="visually-hidden">Feed</h1>
      <div className="markers">
        {rows && <Calendar rows={rows} onChoose={(day) => feed.jumpTo(rowOfDay(rows, day))} />}
        <button
          type="button"
          className="ribbon"
          aria-label="Back to today"
          onClick={() => scrollTo(0, 0)}
        />
      </div>
      <Composer draft={draft} onStamp={stampThought} tools={<DemoTools />} />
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
      <div ref={list} className="days" style={{ height: feed.height }}>
        {rows && source && last >= first && (
          <ol className="days-window" style={{ transform: `translateY(${feed.top}px)` }}>
            {Array.from({ length: last - first + 1 }, (_, k) => {
              const i = first + k;
              const value = rows.values[i] as number;
              const kind = rows.kinds[i];
              if (kind === DAY) {
                const date = dateOfDay(value);
                return (
                  <li key={`d${value}`} className="day" ref={feed.measure(i)} data-day={date}>
                    <DayHeader date={date} thoughts={thoughtsOf(value)} night={night} />
                  </li>
                );
              }
              if (kind === THOUGHT) {
                const thought = thoughtsOf(value)[rows.counts[i] as number];
                if (!thought) return null;
                const earlier = thought.replyTo
                  ? findThought(source.spec, thought.replyTo)
                  : undefined;
                return (
                  <ThoughtEntry
                    key={thought.id}
                    ref={feed.measure(i)}
                    thought={thought}
                    answering={
                      earlier && `${stampDate(earlier.localDate)} — ${firstWords(earlier.body)}`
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
      {rows && (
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
