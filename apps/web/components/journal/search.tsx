"use client";

// Search (spec 11): what the owner types is asked of the index in a worker at every
// keystroke; the answers are read from the device and drawn as the feed draws thoughts, with
// the words that answered under a swipe of the marker, grouped by year under a pencilled
// count of when they happened.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { bars } from "@feed/paper";
import type { Thought } from "@feed/shared";
import type { Order } from "@feed/shared/search/index";
import { highlights } from "@feed/shared/search/match";
import { parseQuery } from "@feed/shared/search/query";
import { Drawn } from "@/components/feed/drawn";
import { ThoughtEntry } from "@/components/feed/thought";
import { Doodle, Ink } from "@/components/paper/ink";
import { journal } from "@/lib/client/journal";
import { placeNames } from "@/lib/client/place-names";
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
  // The field is the browser's own until the page is ready: what was typed before then is
  // kept, not put back to nothing.
  const input = useRef<HTMLInputElement>(null);
  const setQuery = (next: string) => {
    if (input.current && input.current.value !== next) input.current.value = next;
    setQueryState(next);
  };
  const [order, setOrder] = useState<Order>("newest");
  const [limit, setLimit] = useState(PAGE);
  const [found, setFound] = useState<{
    result: SearchResult;
    thoughts: Thought[];
    query: string;
  }>();
  /** Counts up when the journal changes under the search. */
  const [edition, setEdition] = useState(0);
  /** How the index came to be ready: read back, or made (the first time). */
  const [index, setIndex] = useState<"read" | "made">();
  const asked = useRef(0);

  // The query is in the address, so that a search can be come back to.
  useEffect(() => {
    setQuery(input.current?.value || (new URLSearchParams(location.search).get("q") ?? ""));
    void warmSearch().then(setIndex);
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
      const result = await searchFor(text, order, limit);
      if (mine !== asked.current) return;
      const [rows, names] = await Promise.all([(await journal()).many(result.ids), placeNames()]);
      if (mine !== asked.current) return;
      // In the order the index gave them; a thought gone since it answered is left out.
      const byId = new Map(rows.filter((row) => !row.deleted_at).map((row) => [row.id, row]));
      const thoughts = result.ids.flatMap((id) => {
        const row = byId.get(id);
        return row ? [underSky(toThought(row, names))] : [];
      });
      setFound({ result, thoughts, query: text });
    })();
  }, [query, order, limit, edition]);

  const parsed = useMemo(() => parseQuery(found?.query ?? ""), [found?.query]);
  // The years from the first with an answer to this one, each with how many answered.
  const thisYear = new Date().getFullYear();
  const years = useMemo(() => {
    const first = Math.min(thisYear - 10, ...(found ? found.result.years.keys() : []));
    return Array.from({ length: thisYear - first + 1 }, (_, i) => first + i);
  }, [found, thisYear]);
  const counts = years.map((year) => found?.result.years.get(year) ?? 0);
  const chart = useMemo(() => bars(counts, { width: 330, height: 56, seed: 7 }), [counts.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = new Map<number, Thought[]>();
  for (const thought of found?.thoughts ?? []) {
    const year = Number(thought.localDate.slice(0, 4));
    groups.set(year, [...(groups.get(year) ?? []), thought]);
  }
  const pieces = query.split(/\s+/);

  return (
    <div className="search" data-index={index}>
      <h1 className="screen-title">Search</h1>
      <p className="search-back">
        <Link className="chip" href="/" prefetch={false}>
          back to the journal
        </Link>
      </p>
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
      </div>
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
            <span key={found.query} role="status">{`${count(found.result.total)} found`}</span>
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
      {[...groups].map(([year, thoughts]) => (
        <section key={year} className="result-year" aria-label={String(year)}>
          <h2>
            {year} <span className="margin-count">{count(found?.result.years.get(year) ?? 0)}</span>
          </h2>
          <ol className="page">
            {thoughts.map((thought) => (
              <ThoughtEntry
                key={thought.id}
                thought={thought}
                marks={highlights(parsed, thought.body)}
                sketch={(id) => <Drawn id={id} />}
                onOpen={(id) => location.assign(`/t/${id}`)}
              />
            ))}
          </ol>
        </section>
      ))}
      {found && found.thoughts.length < found.result.total && (
        <p>
          <button type="button" className="chip" onClick={() => setLimit((n) => n + PAGE)}>
            more
          </button>
        </p>
      )}
    </div>
  );
}
