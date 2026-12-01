"use client";

// The other screens of a direction, each on the demo archive: search, the places map, a
// year book, the lock, a sketch in progress and the type specimen.
import { useEffect, useMemo, useState } from "react";
import {
  bars,
  coastline,
  ellipse,
  hash,
  heat,
  mapHeight,
  project,
  rect,
  rectangle,
  scribble,
} from "@feed/paper";
import { type Thought } from "@feed/shared";
import { archiveStart } from "@feed/shared/seed";
import { Doodle, Ink, Numerals, once } from "@/components/paper/ink";
import { demoArchive, scan, today } from "@/lib/demo/archive";
import { cityOf, count, dayTitle, MONTHS } from "@/lib/demo/words";
import { type Direction } from "./directions";
import { StampMark, ThoughtScrap } from "./thought";

/** Runs a scan of the archive and gives its result when it has finished. */
function useScan<T>(
  from: string | undefined,
  to: string | undefined,
  key: string,
  make: () => { visit: Parameters<typeof scan>[3]; result: () => T },
) {
  const [result, setResult] = useState<T>();
  useEffect(() => {
    let wanted = true;
    const spec = demoArchive();
    const work = make();
    void scan(spec, from ?? spec.end, to ?? archiveStart(spec), work.visit, () => wanted).then(
      (done) => {
        if (done) setResult(work.result());
      },
    );
    return () => {
      wanted = false;
    };
    // `make` is rebuilt on every render; the scan is restarted only when its key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, key]);
  return result;
}

const thisYear = () => Number(today().slice(0, 4));

export function Search({ direction }: { direction: Direction }) {
  const [query, setQuery] = useState("rain");
  const term = query.trim().toLowerCase();
  const found = useScan(undefined, undefined, term, () => {
    const perYear = new Map<number, number>();
    const shown: Thought[] = [];
    return {
      visit: (page) => {
        if (term.length < 2) return;
        for (const t of page.thoughts) {
          if (!t.body.toLowerCase().includes(term)) continue;
          const year = Number(t.localDate.slice(0, 4));
          perYear.set(year, (perYear.get(year) ?? 0) + 1);
          if (shown.length < 40) shown.push(t);
        }
      },
      result: () => ({ perYear, shown, term }),
    };
  });

  const last = thisYear();
  const years = Array.from({ length: 11 }, (_, i) => last - 10 + i);
  const counts = years.map((year) => found?.perYear.get(year) ?? 0);
  const total = counts.reduce((a, b) => a + b, 0);
  const chart = useMemo(() => bars(counts, { width: 330, height: 56, seed: 7 }), [counts.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = new Map<string, Thought[]>();
  for (const t of found?.shown ?? []) {
    const year = t.localDate.slice(0, 4);
    groups.set(year, [...(groups.get(year) ?? []), t]);
  }

  return (
    <div className="search">
      <h1 className="screen-title">Search</h1>
      <div className="search-field">
        <Doodle name="magnifier" seed={2} tool="ink" size={26} />
        <label htmlFor="query" className="visually-hidden">
          Search your thoughts
        </label>
        <input
          id="query"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoComplete="off"
        />
      </div>
      <figure className="histogram">
        <Ink box={[330, 60]} size={330} weight={1.2}>
          <path className="shade" d={chart.shade} />
          <path d={chart.outline} />
        </Ink>
        <figcaption>
          <span>{years[0]}</span>
          {/* Added when the count is known: a placeholder that grew would move. */}
          {found && <span>{`${count(total)} thoughts mention “${found.term}”`}</span>}
          <span>{years.at(-1)}</span>
        </figcaption>
      </figure>
      {[...groups].map(([year, thoughts]) => (
        <section key={year} className="result-year" aria-label={year}>
          <h2>
            {year}{" "}
            <span className="margin-count">{count(found?.perYear.get(Number(year)) ?? 0)}</span>
          </h2>
          <ol className="page">
            {thoughts.map((t) => (
              <ThoughtScrap key={t.id} thought={t} direction={direction} find={found?.term} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

export function Places({ direction }: { direction: Direction }) {
  const places = useScan(undefined, undefined, "places", () => {
    const cities = new Map<string, { count: number; lat: number; lng: number }>();
    const spots = new Map<string, number>();
    return {
      visit: (page) => {
        for (const t of page.thoughts) {
          if (!t.place || t.lat === null || t.lng === null) continue;
          spots.set(t.place, (spots.get(t.place) ?? 0) + 1);
          const city = cityOf(t.place);
          const seen = cities.get(city) ?? { count: 0, lat: t.lat, lng: t.lng };
          seen.count++;
          cities.set(city, seen);
        }
      },
      result: () => ({
        cities: [...cities].sort((a, b) => b[1].count - a[1].count),
        spots: [...spots].sort((a, b) => b[1] - a[1]).slice(0, 8),
      }),
    };
  });
  const width = 1000;
  const height = mapHeight(width);
  const coast = once("coast", () => coastline(width, 5));

  return (
    <div className="places">
      <h1 className="screen-title">Places</h1>
      <div className="map">
        <Ink
          box={[width, height]}
          weight={direction.tool === "chalk" ? 2.6 : 1.8}
          label="A map of where your thoughts were written"
          className="map-drawing"
        >
          <path className="coast" d={coast} />
          {places?.cities.map(([city, at], i) => {
            const [x, y] = project(at.lat, at.lng, width);
            const r = 5 + Math.sqrt(at.count) * 0.55;
            return (
              <g
                key={city}
                className="map-pin"
                style={{ color: `var(--stamp-${i % direction.stampInks})` }}
              >
                <path
                  d={once(`pin|${city}`, () =>
                    ellipse(x, y, r, r, { seed: hash(city), tool: "ink", passes: 2 }),
                  )}
                  strokeWidth={2.4}
                />
                {i < 3 && (
                  <text x={x + r + 6} y={y + 6} className="map-label">
                    {city}
                  </text>
                )}
              </g>
            );
          })}
        </Ink>
      </div>
      <ol className="place-list">
        {places?.spots.map(([name, n], i) => (
          <li key={name}>
            <StampMark
              text={name.toUpperCase()}
              seed={hash(name)}
              shape={i % 2 ? "rectangle" : direction.stamp}
              direction={direction}
            />
            <span className="margin-count">{count(n)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const STOP = new Set(
  "about after again also always been before being could didn't does every from have here into just like made more most much never note once only other over said self some than that their them then there these they thing things this three those through today tonight what when where which while with would your still good idea".split(
    " ",
  ),
);

export function YearBook({ direction }: { direction: Direction }) {
  const year = thisYear() - 1;
  const book = useScan(`${year}-12-31`, `${year}-01-01`, String(year), () => {
    const perDay = new Map<string, number>();
    const words = new Map<string, number>();
    const places = new Set<string>();
    let thoughts = 0;
    let wordCount = 0;
    let first: Thought | undefined;
    let last: Thought | undefined;
    let busiest: { date: string; thoughts: Thought[] } | undefined;
    return {
      visit: (page) => {
        thoughts += page.thoughts.length;
        perDay.set(page.date, page.thoughts.length);
        last ??= page.thoughts[0];
        first = page.thoughts.at(-1);
        if (!busiest || page.thoughts.length > busiest.thoughts.length) busiest = page;
        for (const t of page.thoughts) {
          if (t.place) places.add(t.place);
          for (const word of t.body.toLowerCase().match(/\p{L}[\p{L}’']+/gu) ?? []) {
            wordCount++;
            if (word.length > 3 && !STOP.has(word)) words.set(word, (words.get(word) ?? 0) + 1);
          }
        }
      },
      result: () => ({
        thoughts,
        wordCount,
        first,
        last,
        busiest,
        perDay,
        places: [...places],
        words: [...words].sort((a, b) => b[1] - a[1]).slice(0, 16),
      }),
    };
  });

  const months = useMemo(() => {
    if (!book) return [];
    const top = Math.max(1, ...book.perDay.values());
    return MONTHS.map((name, m) => {
      const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
      const offset = (new Date(Date.UTC(year, m, 1)).getUTCDay() + 6) % 7;
      const levels = [
        ...Array.from({ length: offset }, () => -1),
        ...Array.from({ length: days }, (_, d) => {
          const n =
            book.perDay.get(
              `${year}-${String(m + 1).padStart(2, "0")}-${String(d + 1).padStart(2, "0")}`,
            ) ?? 0;
          return n === 0 ? 0 : Math.max(1, Math.ceil((n / top) * 4));
        }),
      ];
      return { name, drawn: heat(levels, { columns: 7, cell: 9, gap: 2, seed: year * 13 + m }) };
    });
  }, [book, year]);
  const topWord = book?.words[0]?.[1] ?? 1;

  return (
    <div className="yearbook">
      <h1 className="visually-hidden">The year {year}</h1>
      <Numerals
        text={String(year)}
        seed={year}
        height={direction.id === "c" ? 130 : 104}
        className="year-numerals"
        {...direction.numerals}
      />
      {/* Everything below arrives in one piece, so nothing on the page moves. */}
      {book && (
        <>
          <p className="year-count">
            {count(book.thoughts)} thoughts · {count(book.wordCount)} words ·{" "}
            {count(book.places.length)} places
          </p>
          <div className="bookends">
            <blockquote>
              <span className="bookend-label">the year opened</span>
              {book.first?.body.split("\n")[0]}
            </blockquote>
            <blockquote>
              <span className="bookend-label">and closed</span>
              {book.last?.body.split("\n")[0]}
            </blockquote>
          </div>
          <h2>Month by month</h2>
          <div className="months">
            {months.map((month) => (
              <figure key={month.name}>
                <Ink box={[75, 64]} size={75} weight={0.9}>
                  <path className="shade" d={month.drawn.shade} />
                  <path d={month.drawn.outline} strokeWidth={1.6} />
                </Ink>
                <figcaption>{month.name.slice(0, 3)}</figcaption>
              </figure>
            ))}
          </div>
          <h2>The year&rsquo;s words</h2>
          <p className="words">
            {book.words.map(([word, n], i) => (
              <span
                key={word}
                style={{
                  fontSize: `${0.95 + (n / topWord) * 1.5}rem`,
                  color: `var(--pencil-${i % direction.pencils})`,
                }}
              >
                {word}{" "}
              </span>
            ))}
          </p>
          {book.busiest && (
            <>
              <h2>The busiest day</h2>
              <p className="busiest">
                {dayTitle(book.busiest.date)}, with {count(book.busiest.thoughts.length)} thoughts
              </p>
              <ol className="page">
                {book.busiest.thoughts.slice(0, 3).map((t) => (
                  <ThoughtScrap key={t.id} thought={t} direction={direction} />
                ))}
              </ol>
            </>
          )}
        </>
      )}
    </div>
  );
}

export function Lock({ direction }: { direction: Direction }) {
  const [typed, setTyped] = useState(0);
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "←"];
  const frame = (key: string, i: number) =>
    once(`key|${direction.id}|${key}`, () =>
      direction.id === "b"
        ? rect(3, 3, 62, 62, { seed: i + 40, tool: "ink", passes: 2 })
        : ellipse(34, 34, 29, 29, { seed: i + 40, tool: direction.tool }),
    );
  return (
    <div className="lock">
      <span className="lock-doodle" style={{ color: "var(--pencil-0)" }}>
        <Doodle name="key" seed={9} tool={direction.tool} size={72} />
      </span>
      <h1 className="lock-title">Feed</h1>
      <p className="lock-hint">your passcode</p>
      <p className="lock-dots" role="status" aria-label={`${count(typed)} of six digits entered`}>
        {Array.from({ length: 6 }, (_, i) => (
          <Ink key={i} box={[20, 20]} size={18} weight={1.6}>
            <path
              d={once(`dot|${i}`, () => ellipse(10, 10, 7, 7, { seed: i + 3, tool: "pencil" }))}
            />
            {i < typed && (
              <path
                className="shade"
                d={once(`dotfill|${i}`, () =>
                  scribble(rectangle(4, 4, 12, 12), { seed: i, gap: 2 }),
                )}
              />
            )}
          </Ink>
        ))}
      </p>
      <div className="keypad">
        {keys.map((key, i) =>
          key === "" ? (
            <span key={i} />
          ) : (
            <button
              key={key}
              type="button"
              aria-label={key === "←" ? "Delete" : key}
              onClick={() =>
                setTyped((n) => (key === "←" ? Math.max(0, n - 1) : Math.min(6, n + 1)))
              }
            >
              <Ink
                box={[68, 68]}
                size={68}
                weight={direction.tool === "chalk" ? 2.6 : 1.6}
                className="key-frame"
              >
                <path d={frame(key, i)} />
              </Ink>
              <span>{key}</span>
            </button>
          ),
        )}
      </div>
    </div>
  );
}

const INKS = ["graphite", "black", "ink blue", "red pencil", "ochre"];

export function SketchPad({ direction }: { direction: Direction }) {
  const tool = direction.tool;
  return (
    <div className="sketchpad">
      <h1 className="screen-title">A sketch</h1>
      <div
        className={`canvas stock stock-${direction.scraps[0] ?? direction.page}`}
        role="img"
        aria-label="A drawing in progress: a house, a tree, the sun and two birds"
      >
        <span style={{ left: "8%", top: "34%", color: "var(--ink)" }}>
          <Doodle name="house-and-tree" seed={21} tool={tool} size={230} weight={1.5} />
        </span>
        <span style={{ left: "62%", top: "6%", color: "var(--sketch-4)" }}>
          <Doodle name="sun" seed={22} tool={tool} size={96} weight={2.4} />
        </span>
        <span style={{ left: "16%", top: "10%", color: "var(--sketch-2)" }}>
          <Doodle name="birds" seed={23} tool="ink" size={110} weight={1.8} />
        </span>
        <span style={{ left: "6%", top: "66%", color: "var(--sketch-0)" }}>
          <Doodle name="waves" seed={24} tool={tool} size={150} weight={1.6} />
        </span>
        <span className="in-hand" style={{ left: "58%", top: "62%", color: "var(--sketch-3)" }}>
          <Doodle name="tulip" seed={25} tool={tool} size={90} weight={2.2} />
        </span>
      </div>
      <div className="pencil-case" role="toolbar" aria-label="Drawing tools">
        {[
          ["pencil", "Graphite pencil"],
          ["feather", "Ink pen"],
          ["candle", "Marker"],
          ["eraser", "Eraser"],
        ].map(([icon, label], i) => (
          <button key={icon} type="button" aria-label={label} aria-pressed={i === 0}>
            <Doodle name={icon as string} seed={i + 31} tool="ink" size={34} />
          </button>
        ))}
        <span className="inks">
          {INKS.map((name, i) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={i === 3}
              style={{ color: `var(--sketch-${i})` }}
            >
              <Ink box={[30, 30]} size={30} weight={2.2}>
                <path
                  d={once(`swatch|${i}`, () =>
                    scribble(rectangle(3, 3, 24, 24), { seed: i + 5, gap: 4 }),
                  )}
                />
              </Ink>
            </button>
          ))}
        </span>
        <button type="button" aria-label="Undo">
          <Doodle name="curved-arrow" seed={41} tool="ink" size={30} className="flipped" />
        </button>
        <button type="button" aria-label="Redo">
          <Doodle name="curved-arrow" seed={42} tool="ink" size={30} />
        </button>
      </div>
    </div>
  );
}

export function TypeSpecimen({ direction }: { direction: Direction }) {
  return (
    <div className="type-specimen">
      <h1 className="screen-title">Type</h1>
      <section>
        <h2>Reading · {direction.faces.reading}</h2>
        <p className="body">
          The heron was back on the weir, standing like a question nobody had asked. I walked the
          long way round by the water and thought about how a city becomes yours one corner at a
          time. 0123456789
        </p>
        <p className="body">
          Made the lentil soup tonight. <em>Better than last time.</em>{" "}
          <span className="tag">#kitchen</span>
        </p>
      </section>
      <section>
        <h2>Hand · {direction.faces.hand}</h2>
        <p className="hand-large">Tuesday, the 1st of December</p>
        <p className="hand-small">
          eleven quiet days · what&rsquo;s on your mind · the first, the last
        </p>
      </section>
      <section>
        <h2>Stamp · {direction.faces.stamp}</h2>
        <p className="stamps">
          <StampMark
            text="07:42 · SELLWOOD, PORTLAND"
            seed={5}
            shape="rectangle"
            direction={direction}
          />
          <StampMark
            text="23:10 · KAMO RIVER, KYOTO"
            seed={9}
            shape="ticket"
            direction={direction}
          />
          <StampMark
            text={"KYOTO\n30 NOV"}
            seed={2}
            shape="circle"
            direction={direction}
            size={9}
          />
        </p>
      </section>
      <section>
        <h2>Year numerals · drawn</h2>
        <Numerals text="2027" seed={2027} height={90} {...direction.numerals} />
        <Numerals text="2072" seed={2072} height={90} {...direction.numerals} />
      </section>
    </div>
  );
}
