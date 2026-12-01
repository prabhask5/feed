"use client";

// The feed of a direction on the demo archive: the composer, the pinned strip, days, months,
// quiet gaps and year title pages. Days are made a few at a time as the page is scrolled.
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hash } from "@feed/paper";
import { type Thought } from "@feed/shared";
import { archiveStart } from "@feed/shared/seed";
import { dateOfDay, dayNumber } from "@feed/shared/time";
import { Doodle, Numerals } from "@/components/paper/ink";
import {
  demoArchive,
  findThought,
  nextTask,
  pageOf,
  scan,
  today,
  type Page,
} from "@/lib/demo/archive";
import { cityOf, count, stampDate } from "@/lib/demo/words";
import { type Direction } from "./directions";
import { DayHeader, MonthRule, QuietGap, StampMark, ThoughtScrap } from "./thought";

const firstWords = (text: string) => {
  const line = text.split("\n")[0] ?? "";
  return line.length > 60 ? `${line.slice(0, 58).trimEnd()}…` : line;
};

/** The pages of the archive from `start` backwards, a few more each time `more` is called. */
function usePages(start: string | undefined) {
  const [pages, setPages] = useState<Page[]>([]);
  const state = useRef({ cursor: 0, first: 0, busy: false, wanted: true, end: "" });

  const more = useCallback(async (wantedPages: number) => {
    const s = state.current;
    if (s.busy || !s.end) return;
    s.busy = true;
    const spec = demoArchive(s.end);
    const added: Page[] = [];
    while (added.length < wantedPages && s.cursor >= s.first) {
      await nextTask();
      if (!s.wanted) return;
      const page = pageOf(spec, dateOfDay(s.cursor--));
      if (page.thoughts.length > 0) added.push(page);
    }
    s.busy = false;
    if (added.length > 0) setPages((before) => [...before, ...added]);
  }, []);

  useEffect(() => {
    const end = today();
    const s = state.current;
    Object.assign(s, {
      end,
      cursor: dayNumber(start ?? end),
      first: dayNumber(archiveStart(demoArchive(end))),
      busy: false,
      wanted: true,
    });
    void more(4);
    return () => {
      s.wanted = false;
    };
  }, [start, more]);

  return { pages, more };
}

/** The newest pinned thoughts of the whole archive: the strip clipped above today. */
function usePinned(): Thought[] {
  const [pinned, setPinned] = useState<Thought[]>([]);
  useEffect(() => {
    let wanted = true;
    const spec = demoArchive();
    const found: Thought[] = [];
    void scan(
      spec,
      spec.end,
      archiveStart(spec),
      (page) => {
        if (found.length < 3) found.push(...page.thoughts.filter((t) => t.pinned));
      },
      () => wanted,
    ).then((finished) => {
      if (finished) setPinned(found.slice(0, 3));
    });
    return () => {
      wanted = false;
    };
  }, []);
  return pinned;
}

/** The opening page of a year: reached, going back in time, after the year's last day. */
function YearTitle({ year, direction }: { year: number; direction: Direction }) {
  const [facts, setFacts] = useState<{
    thoughts: number;
    first?: Thought;
    last?: Thought;
    places: string[];
  }>();

  useEffect(() => {
    let wanted = true;
    const spec = demoArchive();
    let thoughts = 0;
    let first: Thought | undefined;
    let last: Thought | undefined;
    const places = new Map<string, number>();
    void scan(
      spec,
      `${year}-12-31`,
      `${year}-01-01`,
      (page) => {
        thoughts += page.thoughts.length;
        last ??= page.thoughts[0];
        first = page.thoughts.at(-1);
        for (const t of page.thoughts) {
          if (t.place) places.set(cityOf(t.place), (places.get(cityOf(t.place)) ?? 0) + 1);
        }
      },
      () => wanted,
    ).then((finished) => {
      if (!finished) return;
      const top = [...places]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([name]) => name);
      setFacts({ thoughts, first, last, places: top });
    });
    return () => {
      wanted = false;
    };
  }, [year]);

  return (
    <li className="year-title" aria-label={`The year ${year}`}>
      <Numerals
        text={String(year)}
        seed={year}
        height={direction.id === "c" ? 150 : 120}
        className="year-numerals"
        {...direction.numerals}
      />
      <p className="year-count">{facts ? `${count(facts.thoughts)} thoughts` : " "}</p>
      <div className="bookends">
        <blockquote>
          <span className="bookend-label">the first</span>
          {facts?.first ? firstWords(facts.first.body) : " "}
        </blockquote>
        <blockquote>
          <span className="bookend-label">the last</span>
          {facts?.last ? firstWords(facts.last.body) : " "}
        </blockquote>
      </div>
      <div className="year-places">
        {facts?.places.map((place, i) => (
          <StampMark
            key={place}
            text={place.toUpperCase()}
            seed={year * 7 + i}
            shape={i % 2 ? "ticket" : "rectangle"}
            direction={direction}
          />
        ))}
      </div>
      <span className="year-doodle" style={{ color: "var(--pencil-0)" }}>
        <Doodle
          name={["fern", "twig", "boat", "kite", "lighthouse", "mountains"][year % 6] as string}
          seed={year}
          tool={direction.tool}
          size={84}
        />
      </span>
    </li>
  );
}

/** The blank scrap at the top of today's page. */
function Composer({
  direction,
  draft,
  onStamp,
}: {
  direction: Direction;
  draft: string;
  onStamp: (text: string) => void;
}) {
  const [text, setText] = useState(draft);
  const field = useRef<HTMLTextAreaElement>(null);

  const stampIt = () => {
    if (!text.trim()) return;
    onStamp(text.trim());
    setText("");
    field.current?.focus();
  };

  return (
    <form
      className={`composer${direction.scraps.length ? " stock stock-plain" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        stampIt();
      }}
    >
      <label htmlFor="thought" className="hint">
        what&rsquo;s on your mind
      </label>
      {/* The field grows with what is written: an unseen copy of the text gives it its height. */}
      <div className="grow" data-text={text}>
        <textarea
          id="thought"
          ref={field}
          // The cursor is the reason the app opens: it is in the first paint.
          autoFocus
          rows={3}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) stampIt();
          }}
        />
      </div>
      <div className="composer-tools">
        <span className="chip">
          <Doodle name="map-pin" seed={3} tool="ink" size={18} />
          Ichijoji, Kyoto
        </span>
        <span className="chip">
          <Doodle name="hourglass" seed={4} tool="ink" size={18} />
          now
        </span>
        <Link className="chip" href={`/design/${direction.id}/sketch`} aria-label="Sketch instead">
          <Doodle name="pencil" seed={5} tool="ink" size={18} />
          sketch
        </Link>
        <button type="submit" className="stamp-button">
          Stamp
        </button>
      </div>
    </form>
  );
}

export function Feed({
  direction,
  night = false,
  start,
  draft = "",
}: {
  direction: Direction;
  night?: boolean;
  /** The first day shown, when it is not today. */
  start?: string;
  /** What is already written in the composer. */
  draft?: string;
}) {
  const { pages, more } = usePages(start);
  const pinned = usePinned();
  const [mine, setMine] = useState<Thought[]>([]);
  const sentinel = useRef<HTMLLIElement>(null);

  useEffect(() => {
    const node = sentinel.current;
    if (!node) return;
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void more(6);
      },
      { rootMargin: "1600px 0px" },
    );
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [more, pages.length]);

  const stampThought = useCallback((body: string) => {
    const now = Date.now();
    const id = `${now
      .toString(16)
      .padStart(12, "0")
      .replace(/^(.{8})(.{4})$/, "$1-$2")}-7000-8000-${String(now % 1e12).padStart(12, "0")}`;
    setMine((before) => [
      {
        id,
        body,
        writtenAt: now,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        localDate: today(),
        lat: null,
        lng: null,
        place: "Ichijoji, Kyoto",
        replyTo: null,
        pinned: false,
        source: "app",
        revision: 1,
      },
      ...before,
    ]);
  }, []);

  const answers = useMemo(() => {
    const spec = pages.length ? demoArchive() : undefined;
    const found = new Map<string, string>();
    for (const page of pages) {
      for (const t of page.thoughts) {
        if (!t.replyTo || !spec) continue;
        const earlier = findThought(spec, t.replyTo);
        if (earlier)
          found.set(t.id, `${stampDate(earlier.localDate)} — ${firstWords(earlier.body)}`);
      }
    }
    return found;
  }, [pages]);

  return (
    <>
      <h1 className="visually-hidden">Feed</h1>
      {!start && (
        <>
          <span className="ribbon" aria-hidden="true" />
          <Composer direction={direction} draft={draft} onStamp={stampThought} />
          {mine.length > 0 && (
            <ol className="page just-stamped" aria-label="Just stamped">
              {mine.map((thought, i) => (
                <ThoughtScrap
                  key={thought.id}
                  thought={thought}
                  direction={direction}
                  fresh={i === 0}
                />
              ))}
            </ol>
          )}
          <section className="pinned" aria-label="Pinned">
            {pinned.map((t) => (
              <a key={t.id} href={`#day-${t.localDate}`} className="pinned-note stock stock-plain">
                <span
                  className="clip-mark"
                  style={{ transform: `rotate(${(hash(t.id) % 9) - 4}deg)` }}
                />
                {firstWords(t.body)}
              </a>
            ))}
          </section>
        </>
      )}
      <ol className="days">
        {pages.map((page, i) => {
          const before = pages[i - 1];
          const quiet = before ? dayNumber(before.date) - dayNumber(page.date) - 1 : 0;
          const newMonth = before && before.date.slice(0, 7) !== page.date.slice(0, 7);
          const newYear = before && before.date.slice(0, 4) !== page.date.slice(0, 4);
          return (
            <Fragment key={page.date}>
              {newYear && (
                <YearTitle year={Number(before.date.slice(0, 4))} direction={direction} />
              )}
              {newMonth && <MonthRule month={page.date.slice(0, 7)} direction={direction} />}
              {quiet > 7 && <QuietGap days={quiet} />}
              <li className="day">
                <section aria-labelledby={`day-${page.date}`}>
                  <DayHeader
                    date={page.date}
                    thoughts={page.thoughts}
                    direction={direction}
                    night={night}
                  />
                  <ol className="page">
                    {page.thoughts.map((thought) => (
                      <ThoughtScrap
                        key={thought.id}
                        thought={thought}
                        direction={direction}
                        answering={answers.get(thought.id)}
                      />
                    ))}
                  </ol>
                </section>
              </li>
            </Fragment>
          );
        })}
        <li ref={sentinel} className="sentinel" aria-hidden="true" />
      </ol>
    </>
  );
}
