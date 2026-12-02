"use client";

// A year as a book to print (spec 15): A5 pages, the year in figures at the front, every
// thought in the order of time, and an index of tags and places at the back. The browser is
// not trusted to break the pages: each block is measured, here, and the pages are packed from
// the heights, so that no thought is split and the index knows which page each one is on.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Thought } from "@feed/shared";
import type { YearStats } from "@feed/shared/almanac";
import { SKETCH_INKS } from "@feed/shared/archive/export";
import { tagsOf } from "@feed/shared/tags";
import { wallTime } from "@feed/shared/time";
import type { Drawing } from "@feed/ink";
import { yearBook } from "@/lib/client/almanac";
import { journal } from "@/lib/client/journal";
import { placeNames } from "@/lib/client/place-names";
import { drawingOf } from "@/lib/client/sketches";
import { toThought } from "@/lib/journal/thought";

type Block =
  | { kind: "day"; key: string; date: string }
  | { kind: "thought"; key: string; thought: Thought; words: string; first: boolean }
  | { kind: "index-head"; key: string }
  | { kind: "index"; key: string; name: string; pages: number[] };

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
const WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayTitle = (date: string) => {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return `${WEEK[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}, ${day} ${MONTHS[month - 1]}`;
};
const clock = (thought: Thought) => {
  const { minutes } = wallTime(thought.writtenAt, thought.tz);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

/** A thought longer than this is more than half a page, and may be told over two. */
const LONG = 1500;
/** The pieces of a long thought, cut where a paragraph, a sentence or a word ends. */
function pieces(body: string): string[] {
  if (body.length <= LONG) return [body];
  const out: string[] = [];
  let rest = body;
  while (rest.length > 1000) {
    const head = rest.slice(0, 1000);
    const cut = Math.max(head.lastIndexOf("\n"), head.lastIndexOf(". ") + 1, head.lastIndexOf(" "));
    const at = cut > 300 ? cut : 1000;
    out.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

function Sketch({ id, onDrawn }: { id: string; onDrawn: () => void }) {
  const [drawing, setDrawing] = useState<Drawing | null>();
  useEffect(() => {
    let wanted = true;
    void drawingOf(id).then((made) => {
      if (!wanted) return;
      setDrawing(made);
      onDrawn();
    });
    return () => {
      wanted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return (
    <div className="print-sketch">
      {drawing && (
        <svg viewBox={`0 0 ${drawing.width} ${drawing.height}`} role="img" aria-label="A sketch">
          {drawing.paths.map((path, i) => (
            <path
              key={i}
              d={path.d}
              fill={SKETCH_INKS[path.ink] ?? SKETCH_INKS[1]}
              opacity={path.opacity === 1 ? undefined : path.opacity}
            />
          ))}
        </svg>
      )}
    </div>
  );
}

const BlockView = memo(function BlockView({
  block,
  onDrawn,
}: {
  block: Block;
  /** Left out where the block is only being measured: a sketch's room does not wait for it. */
  onDrawn?: () => void;
}) {
  if (block.kind === "day") return <h2 className="print-day">{dayTitle(block.date)}</h2>;
  if (block.kind === "index-head") return <h2 className="print-day print-index-head">Index</h2>;
  if (block.kind === "index")
    return (
      <p className="print-entry" data-index={block.name}>
        <span>{block.name}</span> <span className="print-pages">{block.pages.join(", ")}</span>
      </p>
    );
  const { thought } = block;
  return (
    <article
      className="print-thought"
      {...(block.first ? { "data-thought": thought.id, "data-place": thought.place ?? "" } : {})}
    >
      {block.first && (
        <p className="print-when">
          {clock(thought)}
          {thought.place ? ` · ${thought.place}` : ""}
        </p>
      )}
      {block.words && <p className="print-words">{block.words}</p>}
      {block.first &&
        thought.sketchId &&
        (onDrawn ? (
          <Sketch id={thought.sketchId} onDrawn={onDrawn} />
        ) : (
          <div className="print-sketch" />
        ))}
    </article>
  );
});

/** Packs blocks into pages by their heights. A day's heading is never the last thing on a page. */
function pack(blocks: readonly Block[], heights: readonly number[], room: number): Block[][] {
  const pages: Block[][] = [];
  let [page, used] = [[] as Block[], 0];
  const turn = () => {
    if (page.length > 0) pages.push(page);
    [page, used] = [[], 0];
  };
  blocks.forEach((block, i) => {
    const height = heights[i] ?? 0;
    const heads = block.kind === "day" || block.kind === "index-head";
    const needed = heads ? height + (heights[i + 1] ?? 0) : height;
    if (used > 0 && used + needed > room) turn();
    page.push(block);
    used += height;
  });
  turn();
  return pages;
}

const SLICE = 60;
const FRONT = 2;

export function PrintYear() {
  const [year, setYear] = useState<number>();
  const [stats, setStats] = useState<YearStats | null>();
  const [blocks, setBlocks] = useState<Block[]>();
  /** What is being measured: the thoughts, and then the index made from their pages. */
  const [measuring, setMeasuring] = useState<{
    blocks: Block[];
    from: number;
    what: "body" | "index";
  }>();
  const heights = useRef<number[]>([]);
  const [body, setBody] = useState<Block[][]>();
  const [index, setIndex] = useState<Block[][]>();
  const [shown, setShown] = useState(0);
  const [drawn, setDrawn] = useState(0);
  const host = useRef<HTMLDivElement>(null);

  // The year in the address, and its thoughts from the device, oldest first.
  useEffect(() => {
    const asked = Number(
      /\/almanac\/(\d{1,4})\/print/.exec(location.pathname)?.[1] ??
        new URLSearchParams(location.search).get("year"),
    );
    const which = Number.isInteger(asked) && asked > 0 ? asked : new Date().getFullYear();
    setYear(which);
    let wanted = true;
    void (async () => {
      const [store, names] = [await journal(), await placeNames()];
      const rows = await store.between(`${which}-01-01`, `${which}-12-31`);
      const thoughts = rows
        .filter((row) => !row.deleted_at)
        .map((row) => toThought(row, names))
        .sort((a, b) =>
          a.localDate === b.localDate
            ? a.writtenAt - b.writtenAt || (a.id < b.id ? -1 : 1)
            : a.localDate < b.localDate
              ? -1
              : 1,
        );
      const made: Block[] = [];
      let day = "";
      for (const thought of thoughts) {
        if (thought.localDate !== day) {
          day = thought.localDate;
          made.push({ kind: "day", key: `d${day}`, date: day });
        }
        pieces(thought.body).forEach((words, n) =>
          made.push({ kind: "thought", key: `${thought.id}.${n}`, thought, words, first: n === 0 }),
        );
      }
      const book = thoughts.length > 0 ? await yearBook({ kind: "journal" }, which) : undefined;
      if (!wanted) return;
      setStats(book?.stats ?? null);
      setBlocks(made);
      heights.current = [];
      if (made.length > 0) setMeasuring({ blocks: made, from: 0, what: "body" });
    })();
    return () => {
      wanted = false;
    };
  }, []);

  // A slice is measured as soon as it is laid out, and the next one waits for the next frame.
  useLayoutEffect(() => {
    if (!measuring || !host.current) return;
    const body = host.current.querySelector(".print-body") as HTMLElement;
    for (const child of body.children) heights.current.push(child.getBoundingClientRect().height);
    const next = measuring.from + SLICE;
    const frame = requestAnimationFrame(() => {
      if (next < measuring.blocks.length) return setMeasuring({ ...measuring, from: next });
      // The room a page has, less a hair for the difference between a screen and a printer.
      const room = body.getBoundingClientRect().height - 2;
      const pages = pack(measuring.blocks, heights.current, room);
      heights.current = [];
      if (measuring.what === "index") {
        setIndex(pages);
        return setMeasuring(undefined);
      }
      setBody(pages);
      // The index: each tag and each place, with the pages its thoughts are on.
      const found = new Map<string, Set<number>>();
      pages.forEach((page, n) => {
        for (const block of page) {
          if (block.kind !== "thought" || !block.first) continue;
          const names = tagsOf(block.thought.body).map((tag) => `#${tag}`);
          if (block.thought.place) names.push(block.thought.place);
          for (const name of names) {
            const on = found.get(name) ?? new Set<number>();
            on.add(FRONT + n + 1);
            found.set(name, on);
          }
        }
      });
      const entries: Block[] = [...found]
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([name, on]) => ({ kind: "index", key: `i${name}`, name, pages: [...on] }));
      if (entries.length === 0) {
        setIndex([]);
        return setMeasuring(undefined);
      }
      setMeasuring({
        blocks: [{ kind: "index-head", key: "index" }, ...entries],
        from: 0,
        what: "index",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [measuring]);

  const pages = useMemo(() => (body && index ? [...body, ...index] : undefined), [body, index]);
  // The pages come a few at a time, each below the last.
  useEffect(() => {
    if (!pages || shown >= pages.length) return;
    const frame = requestAnimationFrame(() => setShown((n) => Math.min(pages.length, n + 8)));
    return () => cancelAnimationFrame(frame);
  }, [pages, shown]);
  const sketches = useMemo(
    () =>
      (blocks ?? []).filter((b) => b.kind === "thought" && b.first && b.thought.sketchId).length,
    [blocks],
  );
  const onDrawn = useRef(() => setDrawn((n) => n + 1)).current;
  const state =
    blocks === undefined
      ? "reading"
      : blocks.length === 0
        ? "empty"
        : pages && shown >= pages.length && drawn >= sketches
          ? "ready"
          : "laying";
  const slice = measuring?.blocks.slice(measuring.from, measuring.from + SLICE);
  const written = stats ? Object.keys(stats.days).length : 0;

  return (
    <main className="print-book" data-state={state}>
      <div className="print-bar">
        <a className="print-key" href={year ? `/almanac?year=${year}` : "/almanac"}>
          back to the almanac
        </a>
        <span className="print-said" role="status">
          {state === "ready"
            ? `${FRONT + (pages?.length ?? 0)} pages, A5.`
            : state === "empty"
              ? ""
              : "Laying out the pages…"}
        </span>
        <button
          type="button"
          className="print-key"
          disabled={state !== "ready"}
          onClick={() => window.print()}
        >
          print, or save as a PDF
        </button>
      </div>
      {state === "empty" && <p className="print-none">Nothing was written in {year}.</p>}
      {state !== "empty" && year !== undefined && (
        <>
          <section className="print-page print-title" aria-label="Page 1">
            <div className="print-body">
              <h1>{year}</h1>
              <p>a year of passing thoughts</p>
            </div>
            <p className="print-number" />
          </section>
          <section className="print-page" aria-label="Page 2">
            <div className="print-body print-figures">
              <h2 className="print-day">The year in figures</h2>
              {stats && (
                <>
                  <p>
                    {stats.thoughts.toLocaleString("en")} thoughts,{" "}
                    {stats.words.toLocaleString("en")} words, on {written}{" "}
                    {written === 1 ? "day" : "days"}
                    {stats.sketches.length > 0
                      ? `, with ${stats.sketches.length} ${stats.sketches.length === 1 ? "sketch" : "sketches"}`
                      : ""}
                    .
                  </p>
                  <table>
                    <tbody>
                      {MONTHS.map((month, m) => (
                        <tr key={month}>
                          <th scope="row">{month}</th>
                          <td>{stats.months[m] ?? 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {stats.places.length > 0 && (
                    <p>
                      Written most at{" "}
                      {stats.places
                        .slice(0, 5)
                        .map((place) => `${place.name} (${place.count})`)
                        .join(", ")}
                      .
                    </p>
                  )}
                  {stats.tags.length > 0 && (
                    <p>
                      Most about{" "}
                      {stats.tags
                        .slice(0, 8)
                        .map(([tag, count]) => `#${tag} (${count})`)
                        .join(", ")}
                      .
                    </p>
                  )}
                </>
              )}
            </div>
            <p className="print-number">2</p>
          </section>
          {pages?.slice(0, shown).map((page, n) => (
            <section key={n} className="print-page" aria-label={`Page ${FRONT + n + 1}`}>
              <div className="print-body">
                {page.map((block) => (
                  <BlockView key={block.key} block={block} onDrawn={onDrawn} />
                ))}
              </div>
              <p className="print-number">{FRONT + n + 1}</p>
            </section>
          ))}
          {/* Where blocks are measured: a page like the others, that is never seen or printed. */}
          {measuring && (
            <div ref={host} className="print-page print-measure" aria-hidden="true">
              <div className="print-body">
                {slice?.map((block) => (
                  <BlockView key={block.key} block={block} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
