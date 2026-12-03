"use client";

// Search (spec 11): what the owner types is asked of the index in a worker at every
// keystroke; the answers are read from the device and drawn as the feed draws thoughts, with
// the words that answered under a swipe of the marker, grouped by year under a pencilled
// count of when they happened.
import { useEffect, useMemo, useRef, useState } from "react";
import { bars } from "@feed/paper";
import type { Thought } from "@feed/shared";
import type { Order } from "@feed/shared/search/index";
import { highlights } from "@feed/shared/search/match";
import { filterOf, parseQuery, withFilter } from "@feed/shared/search/query";
import { Empty } from "@/components/ui/empty";
import { Drawn } from "@/components/feed/drawn";
import { ThoughtEntry } from "@/components/feed/thought";
import { Doodle, Ink } from "@/components/paper/ink";
import { journal } from "@/lib/client/journal";
import { placeNames } from "@/lib/client/place-names";
import { searchIdeas } from "@/lib/client/meaning";
import { onSearchChanged, searchFor, type SearchResult, warmSearch } from "@/lib/client/search";
import { underSky } from "@/lib/journal/sky";
import { toThought } from "@/lib/journal/thought";

const PAGE = 60;
const ORDERS: [Order, string][] = [
  ["newest", "newest first"],
  ["oldest", "oldest first"],
  ["best", "best match"],
];
/** The filters that are a yes or a no, as chips: pressed, the filter is in the query. */
const FILTERS: [filter: string, label: string][] = [
  ["has:sketch", "sketches"],
  ["has:place", "with a place"],
  ["is:night", "after dark"],
  ["is:pinned", "pinned"],
  ["is:reply", "replies"],
];
/** The parts of the day, as hours on the clock where each thought was written. */
const HOURS: [hours: string, label: string][] = [
  ["5-11", "morning"],
  ["12-17", "afternoon"],
  ["18-21", "evening"],
  ["22-4", "night hours"],
];
const WEATHERS = ["clear", "cloud", "rain", "snow", "storm", "fog", "wind"];
const count = (n: number) => (n === 1 ? "1 thought" : `${n.toLocaleString("en-GB")} thoughts`);
/** The query with a filter put in, or taken out if it is there. */
function toggled(query: string, filter: string): string {
  const pieces = query.split(/\s+/).filter(Boolean);
  return (
    pieces.includes(filter) ? pieces.filter((piece) => piece !== filter) : [...pieces, filter]
  ).join(" ");
}

export function SearchScreen() {
  const [query, setQueryState] = useState("");
  /** The query in the address has been read. */
  const [read, setRead] = useState(false);
  // The field is the browser's own until the page is ready: what was typed before then is
  // kept, not put back to nothing.
  const input = useRef<HTMLInputElement>(null);
  const setQuery = (next: string) => {
    if (input.current && input.current.value !== next) input.current.value = next;
    setQueryState(next);
  };
  const [order, setOrder] = useState<Order>("newest");
  /** By words, on the device; or by ideas (spec 14), which the server answers when meaning is on. */
  const [mode, setMode] = useState<"words" | "ideas">("words");
  const [meaning, setMeaning] = useState(false);
  /** Said when ideas were asked for and the server could not be: words answered instead. */
  const [fell, setFell] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  /** The filters that take a value (a place, hours, a sky, dates) are a press away. */
  const [more, setMore] = useState(false);
  /** The owner's places with the most thoughts, for `at:`. */
  const [places, setPlaces] = useState<string[]>([]);
  useEffect(() => {
    if (!more || places.length > 0) return;
    void (async () => {
      const store = await journal();
      const [counts, names] = await Promise.all([store.placeCounts(), placeNames()]);
      const known = new Map(names);
      setPlaces(
        [...counts]
          .sort(([, a], [, b]) => b - a)
          .flatMap(([id]) => known.get(id) ?? [])
          .filter((name, i, all) => all.indexOf(name) === i)
          .slice(0, 6),
      );
    })();
  }, [more, places.length]);
  const [found, setFound] = useState<{
    result: SearchResult;
    thoughts: Thought[];
    query: string;
    /** In the order of nearness in meaning, and not by year. */
    nearest?: boolean;
  }>();
  /** Counts up when the journal changes under the search. */
  const [edition, setEdition] = useState(0);
  /** How the index came to be ready: read back, or made (the first time). */
  const [index, setIndex] = useState<"read" | "made">();
  const asked = useRef(0);

  // The query is in the address, so that a search can be come back to.
  useEffect(() => {
    setQuery(input.current?.value || (new URLSearchParams(location.search).get("q") ?? ""));
    setRead(true);
    void warmSearch().then(setIndex);
    void journal()
      .then((store) => store.settings())
      .then((settings) => setMeaning(settings.meaning));
    return onSearchChanged(() => setEdition((n) => n + 1));
  }, []);
  useEffect(() => {
    history.replaceState(null, "", query ? `/search?q=${encodeURIComponent(query)}` : "/search");
  }, [query]);

  useEffect(() => {
    const mine = ++asked.current;
    const text = query.trim();
    if (!text) return setFound(undefined);
    void (async () => {
      let result: SearchResult | undefined;
      let nearest = false;
      if (mode === "ideas") {
        // The server reads the words: not at every keystroke, but when the typing rests.
        await new Promise((resolve) => setTimeout(resolve, 350));
        if (mine !== asked.current) return;
        const ids = await searchIdeas(text);
        if (mine !== asked.current) return;
        setFell(ids === undefined);
        if (ids) {
          result = { total: ids.length, ids, years: new Map() };
          nearest = true;
        }
      }
      result ??= await searchFor(text, order, limit);
      if (mine !== asked.current) return;
      const [rows, names] = await Promise.all([(await journal()).many(result.ids), placeNames()]);
      if (mine !== asked.current) return;
      // In the order the index gave them; a thought gone since it answered is left out.
      const byId = new Map(rows.filter((row) => !row.deleted_at).map((row) => [row.id, row]));
      const thoughts = result.ids.flatMap((id) => {
        const row = byId.get(id);
        return row ? [underSky(toThought(row, names))] : [];
      });
      // By ideas, the years are counted from what came back.
      if (result.years.size === 0)
        for (const thought of thoughts) {
          const year = Number(thought.localDate.slice(0, 4));
          result.years.set(year, (result.years.get(year) ?? 0) + 1);
        }
      setFound({ result, thoughts, query: text, nearest });
    })();
  }, [query, order, limit, edition, mode]);

  const parsed = useMemo(() => parseQuery(found?.query ?? ""), [found?.query]);
  // The years from the first with an answer to this one, each with how many answered.
  const thisYear = new Date().getFullYear();
  const years = useMemo(() => {
    const first = Math.min(thisYear - 10, ...(found ? found.result.years.keys() : []));
    return Array.from({ length: thisYear - first + 1 }, (_, i) => first + i);
  }, [found, thisYear]);
  const counts = years.map((year) => found?.result.years.get(year) ?? 0);
  const chart = useMemo(() => bars(counts, { width: 330, height: 56, seed: 7 }), [counts.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // By words the answers are under their years; by ideas they are one list, nearest first.
  const groups = new Map<number, Thought[]>();
  for (const thought of found?.thoughts ?? []) {
    const year = found?.nearest ? 0 : Number(thought.localDate.slice(0, 4));
    groups.set(year, [...(groups.get(year) ?? []), thought]);
  }
  const pieces = query.split(/\s+/);

  return (
    <div className="search" data-index={index}>
      <h1 className="screen-title">Search</h1>
      <div className="search-field">
        <Doodle name="magnifier" seed={2} tool="ink" size={26} />
        <label htmlFor="query" className="visually-hidden">
          Search your thoughts
        </label>
        <input
          id="query"
          type="search"
          ref={input}
          defaultValue=""
          autoFocus
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => {
            setLimit(PAGE);
            setQueryState(event.target.value);
          }}
        />
      </div>
      {meaning && (
        <div className="search-chips" role="group" aria-label="Search by">
          {(["words", "ideas"] as const).map((each) => (
            <button
              key={each}
              type="button"
              className="chip"
              aria-pressed={mode === each}
              onClick={() => {
                setFell(false);
                setMode(each);
              }}
            >
              {each}
            </button>
          ))}
          {/* Room is kept beside the two for what is said. */}
          <span className="ideas-said" role="status">
            {mode === "ideas" && fell
              ? "Ideas need the server, which cannot be reached: these are by words."
              : ""}
          </span>
        </div>
      )}
      <div className="search-chips" role="group" aria-label="Filters">
        {FILTERS.map(([filter, label]) => (
          <button
            key={filter}
            type="button"
            className="chip"
            aria-pressed={pieces.includes(filter)}
            onClick={() => setQuery(toggled(query, filter))}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="chip"
          aria-expanded={more}
          aria-controls="search-more"
          onClick={() => setMore((open) => !open)}
        >
          {more ? "fewer" : "more"}
        </button>
      </div>
      {more && (
        <div id="search-more" className="search-more">
          {(
            [
              ["at", "Place", places.map((name) => [name, name])],
              ["hour", "Time of day", HOURS],
              ["weather", "Weather", WEATHERS.map((sky) => [sky, sky])],
            ] as [key: string, label: string, choices: [string, string][]][]
          ).map(
            ([key, label, choices]) =>
              choices.length > 0 && (
                <div key={key} className="search-chips" role="group" aria-label={label}>
                  <span className="search-more-label">{label.toLowerCase()}</span>
                  {choices.map(([value, shown]) => {
                    const on = filterOf(query, key)?.toLowerCase() === value.toLowerCase();
                    return (
                      <button
                        key={value}
                        type="button"
                        className="chip"
                        aria-pressed={on}
                        onClick={() => setQuery(withFilter(query, key, on ? undefined : value))}
                      >
                        {shown}
                      </button>
                    );
                  })}
                </div>
              ),
          )}
          <div className="search-chips" role="group" aria-label="Dates">
            {(["after", "before"] as const).map((key) => (
              <label key={key} className="search-date">
                <span className="search-more-label">{key}</span>
                <input
                  type="date"
                  aria-label={key === "after" ? "After this day" : "Before this day"}
                  value={
                    /^\d{4}-\d{2}-\d{2}$/.test(filterOf(query, key) ?? "")
                      ? filterOf(query, key)
                      : ""
                  }
                  onChange={(event) =>
                    setQuery(withFilter(query, key, event.target.value || undefined))
                  }
                />
              </label>
            ))}
          </div>
        </div>
      )}
      <figure className="histogram">
        <div className="histogram-bars">
          <Ink box={[330, 60]} size={330} weight={1.2}>
            <path className="shade" d={chart.shade} />
            <path d={chart.outline} />
          </Ink>
          {/* Each year's bar is a way to that year alone. */}
          {found &&
            chart.columns.map((column, i) =>
              counts[i] ? (
                <button
                  key={years[i]}
                  type="button"
                  className="histogram-year"
                  style={{ left: column.x, width: column.width }}
                  aria-pressed={pieces.includes(`in:${years[i]}`)}
                  aria-label={`${years[i]}: ${count(counts[i] as number)}`}
                  onClick={() =>
                    setQuery(
                      toggled(
                        pieces
                          .filter(
                            (piece) => !/^in:\d{4}$/.test(piece) || piece === `in:${years[i]}`,
                          )
                          .join(" "),
                        `in:${years[i]}`,
                      ),
                    )
                  }
                />
              ) : null,
            )}
        </div>
        <figcaption>
          <span>{years[0]}</span>
          {/* Added when the count is known: a placeholder that grew would move. */}
          {found && (
            <span key={`${found.query}|${found.nearest}`} role="status">
              {found.nearest
                ? `the ${found.thoughts.length} nearest`
                : `${count(found.result.total)} found`}
            </span>
          )}
          <span>{years.at(-1)}</span>
        </figcaption>
      </figure>
      <div className="search-chips" role="group" aria-label="Order">
        {ORDERS.map(([each, label]) => (
          <button
            key={each}
            type="button"
            className="chip"
            aria-pressed={order === each}
            onClick={() => setOrder(each)}
          >
            {label}
          </button>
        ))}
      </div>
      {/* Where the answers will be, and only once the query in the address has been read:
          shown before that, it would be taken away again under the owner's eyes. */}
      {read && !query.trim() && (
        <Empty icon="magnifier" title="Every thought you have written." wash={1}>
          Words, &ldquo;a phrase&rdquo;, #tags, or at:a place.
        </Empty>
      )}
      {[...groups].map(([year, thoughts]) => (
        <section
          key={year}
          className="result-year"
          aria-label={year ? String(year) : "Nearest in meaning"}
        >
          <h2>
            {year ? (
              <>
                {year}{" "}
                <span className="margin-count">{count(found?.result.years.get(year) ?? 0)}</span>
              </>
            ) : (
              "nearest in meaning"
            )}
          </h2>
          <ol className="page">
            {thoughts.map((thought) => (
              <ThoughtEntry
                key={thought.id}
                thought={thought}
                marks={found?.nearest ? [] : highlights(parsed, thought.body)}
                sketch={(id) => <Drawn id={id} />}
                onOpen={(id) => location.assign(`/t/${id}`)}
              />
            ))}
          </ol>
        </section>
      ))}
      {found && !found.nearest && found.thoughts.length < found.result.total && (
        <p>
          <button type="button" className="chip" onClick={() => setLimit((n) => n + PAGE)}>
            more
          </button>
        </p>
      )}
    </div>
  );
}
