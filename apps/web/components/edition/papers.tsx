"use client";

// Every paper so far, and finding a story in them (spec 23). A lifetime of days is a list of
// months with their room kept; only the months near the window have their papers in the page.
import { memo, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { riseIn } from "@feed/press";
import { type Entry } from "@feed/shared/edition/paper";
import {
  clock,
  dayOfMonth,
  longDate,
  MONTHS,
  number,
  thoughts,
  weekday,
  weekdayName,
} from "@feed/shared/edition/words";
import { dateOfDay, dayNumber } from "@feed/shared/time";
import { highlights } from "@feed/shared/search/match";
import { parseQuery } from "@feed/shared/search/query";
import { onSearchChanged, searchFor, warmSearch } from "@/lib/client/search";
import { journal } from "@/lib/client/journal";
import { type Month, readEntries, readLeads } from "@/lib/edition/read";
import { Nothing } from "./drawn";
import { Icon, Key, Sheet } from "./parts";

const TILE = { height: 124, down: 14 };
/** How many answers are put on the page at a time. */
const HITS = 40;

interface PapersProps {
  months: readonly Month[];
  today: string;
  /** How many papers lie side by side: what the room kept for a month depends on. */
  across: number;
  /** What leads each day, where it is known already; otherwise it is read from the device. */
  leads?: ReadonlyMap<string, string>;
  /** A day whose paper has to be in the page now, wherever it is scrolled to. */
  reveal?: string;
  onWrite: () => void;
  onToday: () => void;
  onBack: () => void;
  onSettings: () => void;
  onDay: (day: string, from: Element) => void;
  onStory: (id: string, from: Element) => void;
}

export const PapersSheet = memo(function PapersSheet({
  months,
  today,
  across,
  leads,
  reveal,
  onWrite,
  onToday,
  onBack,
  onSettings,
  onDay,
  onStory,
}: PapersProps) {
  const [asked, setAsked] = useState("");
  return (
    <Sheet
      name="papers"
      label="Papers"
      paper={weekday(today)}
      bar={
        <>
          <Key main onClick={onWrite}>
            <Icon name="pen" />
            Write
          </Key>
          <Key onClick={onToday}>Today</Key>
          <Key onClick={onBack}>Back page</Key>
        </>
      }
    >
      <div className="top">
        <h2 className="title">Papers</h2>
        <button type="button" className="text-key" aria-label="Settings" onClick={onSettings}>
          <Icon name="settings" />
        </button>
      </div>
      <label className="find" data-solid>
        <Icon name="find" />
        <input
          type="search"
          aria-label="Find a story"
          placeholder="Find a story"
          autoComplete="off"
          enterKeyHint="search"
          onFocus={({ currentTarget: field }) => {
            void warmSearch();
            // The keyboard goes as soon as what was found is looked through, as in the phone's own apps.
            const away = () => field.blur();
            field.closest("[data-scroll]")?.addEventListener("touchmove", away, { once: true });
          }}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          onChange={(event) => setAsked(event.target.value)}
        />
      </label>
      {asked.trim() ? (
        <Found asked={asked.trim()} today={today} onStory={onStory} />
      ) : months.length > 0 ? (
        months.map((month, i) => (
          <MonthOfPapers
            key={month.month}
            month={month}
            thisYear={today.slice(0, 4)}
            across={across}
            known={leads}
            // The first of them are what the rack opens to: they never wait to be seen.
            shown={i < 2 || (reveal?.startsWith(month.month) ?? false)}
            onDay={onDay}
          />
        ))
      ) : (
        <Nothing art="papers" title="No papers so far.">
          Every day you write becomes one, and lands here.
        </Nothing>
      )}
    </Sheet>
  );
});

const MonthOfPapers = memo(function MonthOfPapers({
  month: { month, days, count },
  thisYear,
  across,
  known,
  shown,
  onDay,
}: {
  month: Month;
  thisYear: string;
  across: number;
  known?: ReadonlyMap<string, string>;
  shown: boolean;
  onDay: (day: string, from: Element) => void;
}) {
  const tiles = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [leads, setLeads] = useState(known);

  useEffect(() => {
    const box = tiles.current as HTMLDivElement;
    // (A busy browser tells of several moments at once, the oldest first: the last is how it is.)
    const window = new IntersectionObserver(
      (moments) => setNear(moments.at(-1)?.isIntersecting ?? false),
      { root: box.closest("[data-scroll]"), rootMargin: "120% 0px" },
    );
    window.observe(box);
    return () => window.disconnect();
  }, []);
  const here = near || shown;
  useEffect(() => {
    if (!here || known) return;
    let wanted = true;
    void journal()
      .then((store) => readLeads(store, month))
      .then((found) => wanted && setLeads(found));
    return () => {
      wanted = false;
    };
    // `days` is a new list whenever a thought has been written, moved or thrown away.
  }, [here, month, days, known]);

  const rows = Math.ceil(days.length / across);
  const [year, at] = month.split("-");
  const name = MONTHS[Number(at) - 1] as string;
  return (
    <section aria-label={`${name} ${year}`}>
      <div className="month">
        <h3>{year === thisYear ? name : `${name} ${year}`}</h3>
        <span>{count === 1 ? "1 thought" : `${count.toLocaleString("en")} thoughts`}</span>
      </div>
      <div
        className="tiles"
        ref={tiles}
        style={{
          height: rows * (TILE.height + TILE.down) - TILE.down,
          gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))`,
        }}
      >
        {here &&
          days.map(({ day, count: written }) => (
            <button
              type="button"
              key={day}
              className={`tile paper-${weekday(day)}`}
              data-day={day}
              data-solid
              data-pile={Math.min(3, written)}
              onClick={(event) => onDay(day, event.currentTarget)}
            >
              <span className="only-read">
                {longDate(day)}, {thoughts(written).toLowerCase()}
              </span>
              <b aria-hidden="true">
                {dayOfMonth(day)}
                <small>{weekdayName(day).slice(0, 3)}</small>
              </b>
              <span aria-hidden="true">{(known ?? leads)?.get(day)}</span>
            </button>
          ))}
      </div>
    </section>
  );
});

/** What a search has found, as it is typed. */
function Found({
  asked,
  today,
  onStory,
}: {
  asked: string;
  today: string;
  onStory: (id: string, from: Element) => void;
}) {
  const [found, setFound] = useState<{ asked: string; total: number; entries: Entry[] }>();
  const [most, setMost] = useState(HITS);
  const [change, setChange] = useState(0);
  // (Only the first search of a long journal takes long enough to be seen.)
  const isAsking = found?.asked !== asked;
  useLayoutEffect(() => {
    const field = document.querySelector(".find");
    field?.toggleAttribute("data-waits", isAsking);
    return () => void field?.removeAttribute("data-waits");
  }, [isAsking]);
  const list = useRef<HTMLDivElement>(null);
  const risen = useRef("");
  useEffect(() => onSearchChanged(() => setChange((n) => n + 1)), []);
  useEffect(() => setMost(HITS), [asked]);
  useEffect(() => {
    let wanted = true;
    void searchFor(asked, "newest", most).then(async ({ total, ids }) => {
      const entries = await readEntries(ids);
      if (wanted) setFound({ asked, total, entries });
    });
    return () => {
      wanted = false;
    };
  }, [asked, most, change]);
  useLayoutEffect(() => {
    if (!found || risen.current === found.asked) return;
    risen.current = found.asked;
    void riseIn([...(list.current?.querySelectorAll(".hit") ?? [])]);
  }, [found]);
  const query = useMemo(() => parseQuery(found?.asked ?? ""), [found?.asked]);

  if (!found) return null;
  const words = /["\u201c-\u201f\u00ab\u00bb]/.test(found.asked) ? found.asked : `“${found.asked}”`;
  if (found.total === 0)
    return (
      <div className="found" role="status">
        <Nothing art="search" title={`Nothing printed mentions ${words}.`} />
      </div>
    );
  return (
    <div className="found" ref={list}>
      <p className="note" role="status" key={found.total + found.asked}>
        {number(found.total)} {found.total === 1 ? "story" : "stories"} with {words}
      </p>
      {found.entries.map((entry, i) => (
        <button
          type="button"
          className="hit"
          // A new answer is a new line, so that the marker goes over it again.
          key={found.asked + entry.id}
          data-story={entry.id}
          style={{ "--k": Math.min(i, 8) } as React.CSSProperties}
          onClick={(event) => onStory(entry.id, event.currentTarget)}
        >
          <span data-headline>
            <Marked text={entry.body} spans={highlights(query, entry.body)} />
          </span>
          <span className="byline">
            {longDate(entry.day)}
            {entry.day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${entry.day.slice(0, 4)}`},{" "}
            {clock(entry.minutes)}
          </span>
        </button>
      ))}
      {found.total > most && <Key onClick={() => setMost(most + HITS)}>Show more</Key>}
    </div>
  );
}

/** How much of a long thought is shown around what was looked for. */
const AROUND = 90;
const LONG = 260;

function Marked({ text, spans }: { text: string; spans: [number, number][] }) {
  let from = 0;
  let to = text.length;
  if (text.length > LONG) {
    const first = spans[0]?.[0] ?? 0;
    if (first > AROUND) from = text.lastIndexOf(" ", first - AROUND) + 1;
    if (to - from > LONG) to = text.indexOf(" ", from + LONG);
    if (to < 0) to = text.length;
  }
  const parts: ReactNode[] = [];
  let at = from;
  for (const [start, end] of spans) {
    if (start < at || end > to) continue;
    // Word by word: a marker goes over one line at a time.
    const words = text.slice(start, end).split(/(?<=\s)(?=\S)/);
    parts.push(
      text.slice(at, start),
      ...words.map((word, i) => (
        <mark key={`${start} ${i}`} data-on={i > 0 || undefined}>
          {word}
        </mark>
      )),
    );
    at = end;
  }
  return (
    <>
      {from > 0 && "… "}
      {parts}
      {text.slice(at, to)}
      {to < text.length && " …"}
    </>
  );
}

/** The shape of the papers until they have been counted: a month of them, and nothing on them. */
export function guessMonths(today: string): Month[] {
  const days = Array.from({ length: 24 }, (_, i) => ({
    day: dateOfDay(dayNumber(today) - i),
    count: 1,
  }));
  return [{ month: today.slice(0, 7), days, count: days.length }];
}
