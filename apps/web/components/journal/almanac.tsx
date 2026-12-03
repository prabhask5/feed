"use client";

// The almanac (spec 12): what the journal adds up to, kept like a ledger. The counting is
// done in a worker and comes whole; every chart is drawn with the toolkit and has a table
// beside it that says the same to someone who cannot see the drawing.
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { bars, coastline, dial, ellipse, hash, heat, mapHeight, project } from "@feed/paper";
import type { Thought } from "@feed/shared";
import type { LifeStats, Pick, PlaceCount } from "@feed/shared/almanac";
import { Drawn } from "@/components/feed/drawn";
import { ThoughtEntry } from "@/components/feed/thought";
import { Ink, Numerals, once } from "@/components/paper/ink";
import { type AlmanacSource, thoughtsOf, watchLife, yearBook } from "@/lib/client/almanac";
import { LOOK } from "@/lib/look";
import type { YearAnswer } from "@/workers/almanac.worker";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const n = (value: number) => value.toLocaleString("en-GB");
const count = (value: number, one: string, many = `${one}s`) =>
  `${n(value)} ${value === 1 ? one : many}`;
const dayWords = (date: string) =>
  `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
const clock = (into: number) => {
  const minutes = (into + 240) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

export interface AlmanacProps {
  source: AlmanacSource;
  /** The year whose book is open; none is the life. */
  year?: number;
  /** The address of a year's book, or of the life. */
  link: (year: number | null) => string;
  /** Opens the journal at a day, where there is a journal to open. */
  toDay?: (date: string) => void;
}

/** The same figures as a chart, for someone who cannot see it. */
function Figures({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: [string, string];
  rows: [string, string | number][];
}) {
  return (
    <table className="visually-hidden">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{head[0]}</th>
          <th scope="col">{head[1]}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{typeof value === "number" ? n(value) : value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Thoughts picked out by the counting, read and drawn in one piece. */
function usePicked(
  source: AlmanacSource,
  picks: (Pick | null | undefined)[],
  key: string,
): Map<string, Thought> | undefined {
  const [found, setFound] = useState<Map<string, Thought>>();
  useEffect(() => {
    let wanted = true;
    const ids = [...new Set(picks.flatMap((pick) => (pick ? [pick.id] : [])))];
    void thoughtsOf(source, { ids }).then(
      (thoughts) => wanted && setFound(new Map(thoughts.map((thought) => [thought.id, thought]))),
    );
    return () => {
      wanted = false;
    };
    // The picks are named by `key`: they are made anew at every drawing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return found;
}
function Entry({ thought, source }: { thought: Thought | undefined; source: AlmanacSource }) {
  if (!thought) return null;
  return (
    <ol className="page">
      <ThoughtEntry
        thought={thought}
        sketch={source.kind === "journal" ? (id) => <Drawn id={id} /> : undefined}
        onOpen={source.kind === "journal" ? (id) => location.assign(`/t/${id}`) : undefined}
      />
    </ol>
  );
}

/** The owner's places on the pencil coastline. */
function PlaceMap({ places, label }: { places: readonly PlaceCount[]; label: string }) {
  const width = 1000;
  const coast = once("coast", () => coastline(width, 5));
  return (
    <div className="map">
      <Ink box={[width, mapHeight(width)]} weight={2.6} label={label} className="map-drawing">
        <path className="coast" d={coast} />
        {places.map((place) => {
          if (place.lat === null || place.lng === null) return null;
          const [x, y] = project(place.lat, place.lng, width);
          const r = 5 + Math.sqrt(place.count) * 0.55;
          return (
            <path
              key={place.name}
              className="map-pin"
              d={once(`pin|${place.name}|${place.count}`, () =>
                ellipse(x, y, r, r, { seed: hash(place.name), tool: "ink", passes: 2 }),
              )}
            />
          );
        })}
      </Ink>
    </div>
  );
}

function Life({ life, source, link, toDay }: AlmanacProps & { life: LifeStats }) {
  const picked = usePicked(
    source,
    [life.first, life.last, life.earliest, life.latest, life.longest],
    [life.first, life.last, life.earliest, life.latest, life.longest]
      .map((pick) => pick?.id)
      .join(),
  );
  /** The year it is, on this device's clock. The almanac is drawn on the device, after it has loaded. */
  const thisYear = new Date().getFullYear();
  const perYear = useMemo(
    () =>
      bars(
        life.years.map(([, count]) => count),
        {
          width: 330,
          height: 90,
          seed: 11,
          // This year is not over: its bar is still being drawn (spec 12).
          open: life.years.findIndex(([year]) => year === thisYear),
        },
      ),
    [life.years, thisYear],
  );
  const hours = useMemo(() => dial(life.hours, { size: 200, seed: 3 }), [life.hours]);
  const week = useMemo(
    () => bars(life.weekdays, { width: 210, height: 60, seed: 9 }),
    [life.weekdays],
  );
  const months = useMemo(
    () => bars(life.months, { width: 300, height: 60, seed: 13 }),
    [life.months],
  );
  // Every week of the years kept: a row for each year, a square for each week.
  const [firstYear, lastYear] = [life.years[0]?.[0] ?? 0, life.years.at(-1)?.[0] ?? 0];
  const weeks = useMemo(() => {
    const top = Math.max(1, ...Object.values(life.weeks));
    const levels: number[] = [];
    const mondays: (string | undefined)[] = [];
    for (let year = firstYear; year <= lastYear && firstYear > 0; year++) {
      // The Monday of the week the year's 4th of January is in: the first week of the year.
      const fourth = Date.UTC(year, 0, 4);
      const first = fourth - ((new Date(fourth).getUTCDay() + 6) % 7) * 86_400_000;
      for (let week = 0; week < 53; week++) {
        const monday = new Date(first + week * 7 * 86_400_000).toISOString().slice(0, 10);
        const count = life.weeks[monday] ?? 0;
        // The 53rd square of a year of 52 weeks is the next year's first: it is left out.
        const belongs =
          week < 52 ||
          new Date(first + week * 7 * 86_400_000 + 3 * 86_400_000).getUTCFullYear() === year;
        levels.push(!belongs ? -1 : count === 0 ? 0 : Math.max(1, Math.ceil((count / top) * 4)));
        mondays.push(belongs ? monday : undefined);
      }
    }
    return {
      drawn: heat(levels, { columns: 53, cell: 5, gap: 1, seed: 21 }),
      mondays,
      rows: Math.max(0, lastYear - firstYear + 1),
    };
  }, [life.weeks, firstYear, lastYear]);
  const topWord = life.words_[0]?.[1] ?? 1;
  const perDay = life.activeDays ? life.thoughts / life.activeDays : 0;
  const facts: [string, string][] = [
    ["thoughts", n(life.thoughts)],
    ["words", n(life.words)],
    ["sketches", n(life.sketches)],
    ["places", n(life.places.length)],
    ["days with a thought", n(life.activeDays)],
    ["years kept", n(life.yearsKept)],
    ["thoughts on a day that has any", perDay.toFixed(1)],
    ...(life.busiest
      ? [
          ["the busiest day", `${dayWords(life.busiest.date)}, with ${n(life.busiest.count)}`] as [
            string,
            string,
          ],
        ]
      : []),
    ...(life.quiet
      ? [
          [
            "the longest quiet",
            `${count(life.quiet.days, "day")}, from ${dayWords(life.quiet.from)}`,
          ] as [string, string],
        ]
      : []),
  ];
  const board = [53 * 6 - 1, Math.max(1, weeks.rows * 6 - 1)] as [number, number];
  return (
    <>
      <section aria-label="Thoughts per year">
        <h2>Year by year</h2>
        <figure className="per-year">
          <div className="histogram-bars">
            <Ink box={[330, 94]} size={330} weight={1.2}>
              <path className="shade" d={perYear.shade} />
              <path d={perYear.outline} />
            </Ink>
            {perYear.columns.map((column, i) => (
              <a
                key={life.years[i]?.[0]}
                className="histogram-year"
                href={link(life.years[i]?.[0] ?? null)}
                style={{ left: column.x, width: column.width }}
                aria-label={`${life.years[i]?.[0]}: ${count(life.years[i]?.[1] ?? 0, "thought")}`}
              />
            ))}
          </div>
          <figcaption>
            <span>{firstYear}</span>
            <span>{lastYear}</span>
          </figcaption>
          <Figures
            caption="Thoughts in each year"
            head={["Year", "Thoughts"]}
            rows={life.years.map(([year, thoughts]) => [String(year), thoughts])}
          />
        </figure>
      </section>
      <section aria-label="Totals">
        <h2>In all</h2>
        <dl className="ledger">
          {facts.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-label="Firsts and lasts">
        <h2>The first, and the latest</h2>
        <Entry thought={picked?.get(life.first?.id ?? "")} source={source} />
        <Entry thought={picked?.get(life.last?.id ?? "")} source={source} />
        {life.earliest && life.latest && (
          <>
            <h3>{`The earliest you were up thinking: ${clock(life.earliest.by)}`}</h3>
            <Entry thought={picked?.get(life.earliest.id)} source={source} />
            <h3>{`And the latest at night: ${clock(life.latest.by)}`}</h3>
            <Entry thought={picked?.get(life.latest.id)} source={source} />
          </>
        )}
      </section>
      <section aria-label="Every week">
        <h2>Every week</h2>
        <figure className="life-calendar">
          {/* A week pressed opens the journal at that week. (The years' own books are the way in for a keyboard.) */}
          <div
            className={`weeks${toDay ? " pressable" : ""}`}
            role="presentation"
            onClick={(event) => {
              const box = event.currentTarget.querySelector("svg")?.getBoundingClientRect();
              if (!toDay || !box) return;
              const [column, row] = [
                Math.floor(((event.clientX - box.left) / box.width) * 53),
                Math.floor(((event.clientY - box.top) / box.height) * weeks.rows),
              ];
              const monday = weeks.mondays[row * 53 + column];
              if (monday && life.weeks[monday]) toDay(monday);
            }}
          >
            <Ink
              box={board}
              weight={0.5}
              label={`Every week of ${count(weeks.rows, "year")}, shaded by how much was written`}
            >
              <path className="shade" d={weeks.drawn.shade} />
              <path d={weeks.drawn.outline} strokeWidth={1} />
            </Ink>
          </div>
          <figcaption>
            <span>{firstYear}</span>
            <span>{lastYear}</span>
          </figcaption>
        </figure>
      </section>
      <section aria-label="Rhythms">
        <h2>Rhythms</h2>
        <div className="rhythms">
          <figure>
            <Ink box={[200, 200]} size={200} weight={1.4} label="The hours of the day">
              <path className="shade" d={hours.shade} />
              <path d={hours.outline} />
            </Ink>
            <figcaption>by the hour</figcaption>
            <Figures
              caption="Thoughts in each hour of the day"
              head={["Hour", "Thoughts"]}
              rows={life.hours.map((value, hour) => [`${hour}:00`, value])}
            />
          </figure>
          <figure>
            <Ink box={[210, 64]} size={210} weight={1.2} label="The days of the week">
              <path className="shade" d={week.shade} />
              <path d={week.outline} />
            </Ink>
            <figcaption>Monday to Sunday</figcaption>
            <Figures
              caption="Thoughts on each day of the week"
              head={["Day", "Thoughts"]}
              rows={life.weekdays.map((value, day) => [WEEK[day] as string, value])}
            />
          </figure>
          <figure>
            <Ink box={[300, 64]} size={300} weight={1.2} label="The months of the year">
              <path className="shade" d={months.shade} />
              <path d={months.outline} />
            </Ink>
            <figcaption>January to December</figcaption>
            <Figures
              caption="Thoughts in each month of the year"
              head={["Month", "Thoughts"]}
              rows={life.months.map((value, month) => [MONTHS[month] as string, value])}
            />
          </figure>
        </div>
      </section>
      {life.places.length > 0 && (
        <section aria-label="Places">
          <h2>Places</h2>
          <p className="almanac-said">
            {`${count(life.places.length, "place")}. Most of all at ${life.home?.name} (${count(life.home?.count ?? 0, "thought")})`}
            {life.farthest
              ? `; the farthest from there, ${life.farthest.place.name}, ${n(Math.round(life.farthest.km))} km away.`
              : "."}
          </p>
          <PlaceMap places={life.places} label="A map of every place" />
          <Figures
            caption="Thoughts at each place"
            head={["Place", "Thoughts"]}
            rows={life.places.slice(0, 40).map((place) => [place.name, place.count])}
          />
        </section>
      )}
      <section aria-label="Words">
        <h2>Words</h2>
        <p className="words">
          {life.words_.map(([word, times], i) => (
            <span
              key={word}
              title={count(times, "time")}
              style={{
                fontSize: `${0.95 + (times / topWord) * 1.5}rem`,
                color: `var(--pencil-${i % LOOK.pencils})`,
              }}
            >
              {word}{" "}
            </span>
          ))}
        </p>
        <Figures caption="The most written words" head={["Word", "Times"]} rows={life.words_} />
        {life.tagsByYear.some(([, tags]) => tags.length > 0) && (
          <>
            <h3>Tags, year by year</h3>
            <ul className="tag-years">
              {life.tagsByYear.map(([year, tags]) =>
                tags.length ? (
                  <li key={year}>
                    <a href={link(year)}>{year}</a>{" "}
                    {tags
                      .slice(0, 6)
                      .map(([tag, times]) => `#${tag} (${n(times)})`)
                      .join(", ")}
                  </li>
                ) : null,
              )}
            </ul>
          </>
        )}
        {life.longest && (
          <>
            <h3>{`The longest thought: ${count(life.longest.by, "word")}`}</h3>
            <Entry thought={picked?.get(life.longest.id)} source={source} />
          </>
        )}
      </section>
    </>
  );
}

function YearBook({ book, year, source, link }: AlmanacProps & { book: YearAnswer; year: number }) {
  const stats = book.stats;
  const busiest = useMemo(() => {
    let best: { date: string; count: number } | undefined;
    for (const [date, times] of Object.entries(stats?.days ?? {}))
      if (!best || times > best.count || (times === best.count && date < best.date))
        best = { date, count: times };
    return best;
  }, [stats]);
  const picked = usePicked(
    source,
    [stats?.first, stats?.last, stats?.earliest, stats?.latest],
    `${year}|${stats?.first?.id}|${stats?.last?.id}|${stats?.earliest?.id}|${stats?.latest?.id}`,
  );
  // The busiest day's thoughts, the year's drawings, and a thought from one, five and ten years before.
  const [more, setMore] = useState<{
    busy: Thought[];
    drawn: Thought[];
    then: [number, Thought][];
  }>();
  useEffect(() => {
    let wanted = true;
    if (!stats) return;
    void (async () => {
      const busy = busiest ? await thoughtsOf(source, { date: busiest.date }) : [];
      const drawn = await thoughtsOf(source, { ids: stats.sketches.slice(0, 60) });
      const then: [number, Thought][] = [];
      const last = (await thoughtsOf(source, { ids: stats.last ? [stats.last.id] : [] }))[0];
      for (const back of [1, 5, 10]) {
        const [first] = last
          ? await thoughtsOf(source, { date: `${year - back}${last.localDate.slice(4)}` })
          : [];
        if (first) then.push([back, first]);
      }
      if (wanted) setMore({ busy, drawn, then });
    })();
    return () => {
      wanted = false;
    };
    // Asked again only for another year, or when the year's thoughts are others.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, stats?.thoughts, stats?.last?.id]);
  const months = useMemo(() => {
    const top = Math.max(1, ...Object.values(stats?.days ?? {}));
    return MONTHS.map((name, m) => {
      const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
      const offset = (new Date(Date.UTC(year, m, 1)).getUTCDay() + 6) % 7;
      const levels = [
        ...Array.from({ length: offset }, () => -1),
        ...Array.from({ length: days }, (_, d) => {
          const times =
            stats?.days[
              `${year}-${String(m + 1).padStart(2, "0")}-${String(d + 1).padStart(2, "0")}`
            ] ?? 0;
          return times === 0 ? 0 : Math.max(1, Math.ceil((times / top) * 4));
        }),
      ];
      return {
        name,
        total: stats?.months[m] ?? 0,
        drawn: heat(levels, { columns: 7, cell: 9, gap: 2, seed: year * 13 + m }),
      };
    });
  }, [stats, year]);
  const topWeight = book.words[0]?.weight ?? 1;
  const turns = (
    <p className="page-turns">
      {book.before ? <a href={link(book.before)}>{`← ${book.before}`}</a> : <span />}
      <a href={link(null)}>the whole life</a>
      {book.after ? <a href={link(book.after)}>{`${book.after} →`}</a> : <span />}
    </p>
  );
  if (!stats) {
    return (
      <>
        <p className="sheet-said">{`Nothing was written in ${year}.`}</p>
        {turns}
      </>
    );
  }
  const first = picked?.get(stats.first?.id ?? "");
  const last = picked?.get(stats.last?.id ?? "");
  return (
    <>
      <p className="year-count">{`${count(stats.thoughts, "thought")} · ${count(stats.words, "word")} · ${count(stats.sketches.length, "sketch", "sketches")} · ${count(stats.places.length, "place")}`}</p>
      {/* Everything below that has to be read arrives in one piece, so nothing on the page moves. */}
      {picked && more && (
        <>
          <div className="bookends">
            <blockquote>
              <span className="bookend-label">the year opened</span>
              {first?.body.split("\n")[0] || "with a drawing"}
            </blockquote>
            <blockquote>
              <span className="bookend-label">and closed</span>
              {last?.body.split("\n")[0] || "with a drawing"}
            </blockquote>
          </div>
          {stats.earliest && stats.latest && (
            <p className="almanac-said">{`The earliest of the day at ${clock(stats.earliest.by)}; the latest at night at ${clock(stats.latest.by)}.`}</p>
          )}
          <h2>Month by month</h2>
          <div className="months">
            {months.map((month) => (
              <figure key={month.name}>
                <Ink
                  box={[75, 64]}
                  size={75}
                  weight={0.9}
                  label={`${month.name}: ${count(month.total, "thought")}`}
                >
                  <path className="shade" d={month.drawn.shade} />
                  <path d={month.drawn.outline} strokeWidth={1.6} />
                </Ink>
                <figcaption>{month.name.slice(0, 3)}</figcaption>
              </figure>
            ))}
          </div>
          <Figures
            caption={`Thoughts in each month of ${year}`}
            head={["Month", "Thoughts"]}
            rows={months.map((month) => [month.name, month.total])}
          />
          {book.words.length > 0 && (
            <>
              <h2>The year&rsquo;s words</h2>
              <p className="words">
                {book.words.map(({ word, weight }, i) => (
                  <span
                    key={word}
                    style={{
                      fontSize: `${0.95 + (weight / topWeight) * 1.5}rem`,
                      color: `var(--pencil-${i % LOOK.pencils})`,
                    }}
                  >
                    {word}{" "}
                  </span>
                ))}
              </p>
              <Figures
                caption={`The words that were ${year}'s more than any other year's`}
                head={["Word", "Times"]}
                rows={book.words.map(({ word, count: times }) => [word, times])}
              />
            </>
          )}
          {busiest && (
            <>
              <h2>The busiest day</h2>
              <p className="busiest">{`${dayWords(busiest.date)}, with ${count(busiest.count, "thought")}`}</p>
              <ol className="page">
                {more.busy.slice(0, 3).map((thought) => (
                  <ThoughtEntry
                    key={thought.id}
                    thought={thought}
                    sketch={source.kind === "journal" ? (id) => <Drawn id={id} /> : undefined}
                  />
                ))}
              </ol>
            </>
          )}
          {stats.places.length > 0 && (
            <>
              <h2>The year&rsquo;s places</h2>
              <PlaceMap places={stats.places} label={`A map of the places of ${year}`} />
              <Figures
                caption={`Thoughts at each place in ${year}`}
                head={["Place", "Thoughts"]}
                rows={stats.places.slice(0, 40).map((place) => [place.name, place.count])}
              />
              {book.fresh.length > 0 && (
                <p className="almanac-said">{`New this year: ${book.fresh.map((place) => `${place.name} (${dayWords(place.first).replace(/ \d{4}$/, "")})`).join(", ")}.`}</p>
              )}
            </>
          )}
          {more.drawn.length > 0 && (
            <>
              <h2>Sketches of the year</h2>
              <ol className="page">
                {more.drawn.map((thought) => (
                  <ThoughtEntry
                    key={thought.id}
                    thought={thought}
                    sketch={source.kind === "journal" ? (id) => <Drawn id={id} /> : undefined}
                  />
                ))}
              </ol>
            </>
          )}
          {more.then.length > 0 && (
            <>
              <h2>Then and now</h2>
              {more.then.map(([back, thought]) => (
                <div key={back}>
                  <p className="almanac-said">
                    {back === 1 ? "A year before:" : `${back} years before:`}
                  </p>
                  <Entry thought={thought} source={source} />
                </div>
              ))}
            </>
          )}
          {/* With the rest, under it: it is never somewhere it will be pushed from. */}
          {turns}
        </>
      )}
    </>
  );
}

export function Almanac(props: AlmanacProps) {
  const { source, year } = props;
  const [life, setLife] = useState<LifeStats>();
  const [book, setBook] = useState<YearAnswer>();
  useEffect(() => watchLife(source, (now) => setLife(now.life)), [source]);
  // A year's book is asked for again when the life is counted again: its thoughts may be others.
  useEffect(() => {
    let wanted = true;
    if (year === undefined || !life) return;
    void yearBook(source, year).then((found) => wanted && setBook(found));
    return () => {
      wanted = false;
    };
  }, [source, year, life]);
  let page: ReactNode;
  if (year === undefined)
    page =
      life &&
      (life.thoughts === 0 ? (
        <p className="sheet-said">Nothing has been written yet.</p>
      ) : (
        <Life {...props} life={life} />
      ));
  else page = book && <YearBook {...props} book={book} year={year} />;
  return (
    <div
      className={year === undefined ? "almanac" : "almanac yearbook"}
      data-ready={page ? "" : undefined}
    >
      {year === undefined ? (
        <h1 className="screen-title">Almanac</h1>
      ) : (
        <>
          <h1 className="visually-hidden">The year {year}</h1>
          <Numerals
            text={String(year)}
            seed={year}
            height={130}
            className="year-numerals"
            {...LOOK.numerals}
          />
        </>
      )}
      {page}
    </div>
  );
}
