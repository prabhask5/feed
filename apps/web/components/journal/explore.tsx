"use client";

// The doorways (spec 11): ways back into the journal that are not a search. Each is read
// from the device, on the device: the thoughts themselves from the store, the counts from
// the search index in its worker. One page holds them all, and the address says which.
import Link from "next/link";
import {
  type CSSProperties,
  Fragment,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  bars,
  coastline,
  dial,
  ellipse,
  hash,
  mapHeight,
  project,
  trend,
  unproject,
} from "@feed/paper";
import type { PlaceRow, ThoughtRow } from "@feed/local";
import type { Thought } from "@feed/shared";
import { tokens } from "@feed/shared/search/fold";
import type { Contents, When } from "@feed/shared/search/index";
import { Drawn } from "@/components/feed/drawn";
import { StampMark, ThoughtEntry } from "@/components/feed/thought";
import { Empty } from "@/components/ui/empty";
import { Doodle, Ink, once } from "@/components/paper/ink";
import { answerLine } from "@/lib/client/answers";
import { onThisDay, riffle, threads, today, townsIn } from "@/lib/client/explore";
import { journal } from "@/lib/client/journal";
import { knownPlaceNames, placeNames } from "@/lib/client/place-names";
import { contentsOf, searchFor, whenFor } from "@/lib/client/search";
import { underSky } from "@/lib/journal/sky";
import { toThought } from "@/lib/journal/thought";

const DOORS = [
  ["today", "On this day", "today's date, in every earlier year", "calendar"],
  ["riffle", "Riffle", "flick the pages and land somewhere", "book"],
  ["places", "Places", "a map of where you wrote", "map-pin"],
  ["clock", "The clock", "what you think about at 3 am", "hourglass"],
  ["index", "The index", "every tag and place, as at the back of a book", "asterism"],
  ["word", "Word lens", "when a word came into your life", "glasses"],
  ["sketches", "Sketchbook", "only the drawings", "house-and-tree"],
  ["threads", "Threads", "thoughts that answer earlier ones", "loops"],
] as const;
type Door = (typeof DOORS)[number][0] | "echoes" | "constellation";

/** The constellation (spec 14) comes with meaning, and with its worker: it is loaded when its door is opened. */
const Constellation = lazy(() =>
  import("./constellation").then((m) => ({ default: () => <m.Constellation /> })),
);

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
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const count = (n: number) => (n === 1 ? "1 thought" : `${n.toLocaleString("en-GB")} thoughts`);
const dayWords = (date: string) =>
  `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
/** To the journal, opened at a day. */
const toDay = (date: string) => {
  sessionStorage.setItem("fd-jump", date);
  location.assign("/");
};
const search = (query: string) => `/search?q=${encodeURIComponent(query)}`;

/**
 * Rows as thoughts to draw, with their places' names. The names are read before any door is
 * opened (see `Explore`), so a list is drawn whole the moment its rows are in hand: a list
 * that filled in later would push whatever is under it.
 */
function useThoughts(rows: readonly ThoughtRow[] | undefined): Thought[] | undefined {
  return useMemo(() => {
    const names = knownPlaceNames();
    return rows?.filter((row) => !row.deleted_at).map((row) => underSky(toThought(row, names)));
  }, [rows]);
}
function Thoughts({
  rows,
  answer = false,
}: {
  rows: readonly ThoughtRow[] | undefined;
  answer?: boolean;
}) {
  const thoughts = useThoughts(rows);
  return (
    <ol className="page">
      {thoughts?.map((thought) => (
        <Fragment key={thought.id}>
          <ThoughtEntry
            thought={thought}
            sketch={(id) => <Drawn id={id} />}
            onOpen={(id) => location.assign(`/t/${id}`)}
            answering={thought.replyTo ? answerLine(thought.replyTo) : undefined}
          />
          {/* An earlier thought met again can be answered (spec 13). */}
          {answer && (
            <li className="answer-this">
              <a className="chip" href={`/?reply=${thought.id}`}>
                answer this
              </a>
            </li>
          )}
        </Fragment>
      ))}
    </ol>
  );
}
/** Something read once when the door opens. */
function useRead<T>(read: () => Promise<T>, key: unknown = 0): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let wanted = true;
    void read().then((found) => wanted && setValue(found));
    return () => {
      wanted = false;
    };
    // `read` is made anew at every drawing; the door asks again only when its key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return value;
}

function OnThisDay() {
  const date = today();
  const years = useRead(() => onThisDay(date));
  return (
    <>
      <p className="quiet">{`The ${dayWords(date).replace(/ \d{4}$/, "")}s before this one.`}</p>
      {years?.length === 0 && (
        <Empty icon="calendar" title="Nothing was written on this day in an earlier year." wash={4}>
          Come back to this page a year from now.
        </Empty>
      )}
      {years?.map(({ year, rows }) => (
        <section key={year} className="result-year" aria-label={String(year)}>
          <h2>
            {year} <span className="margin-count">{count(rows.length)}</span>
          </h2>
          <Thoughts rows={rows} answer />
        </section>
      ))}
    </>
  );
}

function Riffle() {
  // A seed in the address draws the same thought again; without one, each riffle is new.
  const [seed, setSeed] = useState<number>();
  useEffect(() => {
    const given = Number(new URLSearchParams(location.search).get("seed"));
    setSeed(given || Math.floor(Math.random() * 2 ** 31) + 1);
  }, []);
  // The landing, with the riffle it is of: while the next is being drawn the last one stays.
  const landed = useRead(
    async () => (seed === undefined ? undefined : { seed, row: (await riffle(seed)) ?? null }),
    seed,
  );
  const row = landed?.row;
  const rows = useMemo(() => (row ? [row] : undefined), [row]);
  // A shake riffles too, where the phone says it may be listened to.
  const [shaking, setShaking] = useState(false);
  useEffect(() => {
    if (!shaking) return;
    let last = 0;
    const shaken = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      if (!a || Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0) < 25 || Date.now() - last < 1200) return;
      last = Date.now();
      setSeed((n) => (n ?? 0) + 1);
    };
    addEventListener("devicemotion", shaken);
    return () => removeEventListener("devicemotion", shaken);
  }, [shaking]);
  const listen = async () => {
    const motion = window.DeviceMotionEvent as unknown as
      { requestPermission?: () => Promise<string> } | undefined;
    if (!motion) return;
    const allowed = motion.requestPermission
      ? await motion.requestPermission().catch(() => "denied")
      : "granted";
    setShaking(allowed === "granted");
  };
  return (
    <>
      <div className="explore-keys">
        <button type="button" className="chip" onClick={() => setSeed((n) => (n ?? 0) + 1)}>
          riffle again
        </button>
        <button
          type="button"
          className="chip"
          disabled={!row}
          onClick={() => row && toDay(row.local_date)}
        >
          show me that day
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={shaking}
          onClick={() => void (shaking ? setShaking(false) : listen())}
        >
          shake to riffle
        </button>
      </div>
      {row === null && <p className="sheet-said">There is nothing to land on yet.</p>}
      <div className="landing" data-riffle={landed?.seed}>
        {row && <p className="quiet">{dayWords(row.local_date)}</p>}
        <Thoughts rows={rows} answer />
      </div>
    </>
  );
}

function Places() {
  const found = useRead(async () => {
    const store = await journal();
    const [places, counts] = [await store.places(), await store.placeCounts()];
    return places
      .map((place) => ({ place, n: counts.get(place.id) ?? 0 }))
      .filter((each) => each.n > 0)
      .sort((a, b) => b.n - a.n);
  });
  const [open, setOpen] = useState<PlaceRow>();
  const rows = useRead(
    async () =>
      open
        ? (await (await journal()).atPlace(open.id)).sort((a, b) =>
            a.written_at < b.written_at ? -1 : 1,
          )
        : undefined,
    open?.id,
  );
  // The map is the baked coastline and the owner's places: nothing is fetched to draw it.
  const [zoom, setZoom] = useState(1);
  const width = 1000;
  const height = mapHeight(width);
  const coast = once("coast", () => coastline(width, 5));
  const pinned = found?.filter((each) => each.place.lat !== null && each.place.lng !== null) ?? [];
  // Enlarged, it is about the place that is open, or the one with the most thoughts.
  const about = (open && open.lat !== null ? open : pinned[0]?.place) as PlaceRow | undefined;
  const [cx, cy] =
    about && about.lat !== null && about.lng !== null
      ? project(about.lat, about.lng, width)
      : [width / 2, height / 2];
  const [w, h] = [width / zoom, height / zoom];
  const box =
    zoom === 1
      ? [0, 0, width, height]
      : [
          Math.min(width - w, Math.max(0, cx - w / 2)),
          Math.min(height - h, Math.max(0, cy - h / 2)),
          w,
          h,
        ];
  // Nearer than the world, the map names the largest towns in view (spec 11): from the list
  // of towns the device already has for naming places. Nothing is asked of anyone.
  const [x0, y0, bw, bh] = box as [number, number, number, number];
  const towns = useRead(async () => {
    if (zoom === 1) return [];
    const [north, west] = unproject(x0, y0, width);
    const [south, east] = unproject(x0 + bw, y0 + bh, width);
    // The largest first, and none so near a larger one that their names would run together.
    const kept: { name: string; lat: number; lng: number; at: readonly [number, number] }[] = [];
    for (const town of await townsIn([south, west, north, east], 60)) {
      const at = project(town.lat, town.lng, width);
      const crowded = kept.some(
        (other) => Math.hypot(other.at[0] - at[0], (other.at[1] - at[1]) * 2.5) < bw / 5,
      );
      if (crowded) continue;
      kept.push({ ...town, at });
      if (kept.length === 12) break;
    }
    return kept;
  }, `${zoom}|${x0}|${y0}`);
  return (
    <>
      <div className="explore-keys">
        {[1, 4, 16, 64].map((times) => (
          <button
            key={times}
            type="button"
            className="chip"
            aria-pressed={zoom === times}
            onClick={() => setZoom(times)}
          >
            {times === 1 ? "the world" : `${times}× nearer`}
          </button>
        ))}
      </div>
      <div className="map">
        <svg
          className="ink map-drawing"
          viewBox={box.join(" ")}
          role="img"
          aria-label="A map of where your thoughts were written"
          strokeWidth={2.6 / Math.sqrt(zoom)}
        >
          <path className="coast" d={coast} />
          {towns?.map((town) => {
            const [x, y] = project(town.lat, town.lng, width);
            const r = 2.4 / Math.sqrt(zoom) / Math.sqrt(zoom / 4);
            return (
              <g key={`${town.name}|${town.lat}`} className="map-town">
                <circle cx={x} cy={y} r={r} />
                <text x={x + r * 2.2} y={y + r} fontSize={(30 / zoom) * 0.9}>
                  {town.name}
                </text>
              </g>
            );
          })}
          {pinned.map(({ place, n }) => {
            const [x, y] = project(place.lat as number, place.lng as number, width);
            const r = (5 + Math.sqrt(n) * 0.55) / Math.sqrt(zoom);
            return (
              <path
                key={place.id}
                className="map-pin"
                d={ellipse(x, y, r, r, { seed: hash(place.id), tool: "ink", passes: 2 })}
              />
            );
          })}
        </svg>
      </div>
      {found?.length === 0 && (
        <Empty icon="map-pin" title="No thought has a place yet." wash={2}>
          Place is switched on in Settings.
        </Empty>
      )}
      <ol className="place-list">
        {found?.map(({ place, n }, i) => (
          <li key={place.id}>
            <button
              type="button"
              className="place-pick"
              aria-pressed={open?.id === place.id}
              onClick={() => setOpen(open?.id === place.id ? undefined : place)}
            >
              <StampMark
                text={place.name.toUpperCase()}
                seed={hash(place.id)}
                shape={i % 2 ? "rectangle" : "ticket"}
              />
              <span className="margin-count">{count(n)}</span>
            </button>
          </li>
        ))}
      </ol>
      {open && (
        <section className="result-year" aria-label={open.name}>
          <h2>{open.name}</h2>
          <Thoughts rows={rows} />
        </section>
      )}
    </>
  );
}

function Clock() {
  const when = useRead(() => whenFor(""));
  const [hour, setHour] = useState<number>();
  const found = useRead(
    async () => (hour === undefined ? undefined : searchFor(`hour:${hour}`, "newest", 40)),
    hour,
  );
  const rows = useRead(async () => (found ? (await journal()).many(found.ids) : undefined), found);
  const face = useMemo(() => (when ? dial(when.hours, { size: 240, seed: 3 }) : undefined), [when]);
  const week = useMemo(
    () => (when ? bars(when.weekdays, { width: 280, height: 70, seed: 9 }) : undefined),
    [when],
  );
  return (
    <>
      <figure className="clock">
        <Ink
          box={[240, 240]}
          size={240}
          weight={1.4}
          label="The hours of the day your thoughts were written in"
        >
          {face && <path className="shade" d={face.shade} />}
          {face && <path d={face.outline} />}
        </Ink>
      </figure>
      <div className="explore-keys hours" role="group" aria-label="An hour of the day">
        {/* All twenty-four from the first, so that nothing under them moves when the counts come. */}
        {(when?.hours ?? Array<number>(24).fill(0)).map((n, each) => (
          <button
            key={each}
            type="button"
            className="chip"
            aria-pressed={hour === each}
            aria-label={`${each}:00, ${count(n)}`}
            disabled={n === 0}
            onClick={() => setHour(hour === each ? undefined : each)}
          >
            {each}
          </button>
        ))}
      </div>
      <figure className="week">
        <Ink
          box={[280, 74]}
          size={280}
          weight={1.2}
          label="The days of the week your thoughts were written on"
        >
          {week && <path className="shade" d={week.shade} />}
          {week && <path d={week.outline} />}
        </Ink>
        <figcaption>
          {WEEK.map((day, i) => (
            <span key={day} title={count(when?.weekdays[i] ?? 0)}>
              {day}
            </span>
          ))}
        </figcaption>
      </figure>
      {hour !== undefined && found && (
        <section className="result-year" aria-label={`${hour}:00`}>
          <h2>
            {`${hour}:00`} <span className="margin-count">{count(found.total)}</span>
          </h2>
          <Thoughts rows={rows} />
          {found.total > found.ids.length && (
            <p>
              <Link className="chip" href={search(`hour:${hour}`)} prefetch={false}>
                all of them
              </Link>
            </p>
          )}
        </section>
      )}
    </>
  );
}

function Contents_() {
  const contents = useRead<Contents>(() => contentsOf());
  const part = (title: string, lines: Contents["tags"], query: (name: string) => string) => (
    <section className="index-part" aria-label={title}>
      <h2>{title}</h2>
      {lines.length === 0 && <p className="sheet-said">None yet.</p>}
      <ul className="index-lines">
        {lines.map((line) => (
          <li key={line.name}>
            <Link href={search(query(line.name))} prefetch={false}>
              {title === "Tags" ? `#${line.name}` : line.name}
            </Link>
            <span className="index-days">
              {line.days.map((day, i) => (
                <span key={day}>
                  {i === line.days.length - 1 && line.more > 0 ? ` … ` : i > 0 ? ", " : " "}
                  <button type="button" onClick={() => toDay(day)}>
                    {dayWords(day)}
                  </button>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <>
      {contents && part("Tags", contents.tags, (name) => `#${name}`)}
      {contents && part("Places", contents.places, (name) => `at:"${name}"`)}
    </>
  );
}

function WordLens() {
  const [word, setWord] = useState("");
  useEffect(() => setWord(new URLSearchParams(location.search).get("word") ?? ""), []);
  const asked = tokens(word)[0] ?? "";
  const when = useRead<When | undefined>(async () => (asked ? whenFor(asked) : undefined), asked);
  const ends = useRead(
    async () =>
      when?.first
        ? (await journal()).many([...new Set([when.first, when.last as string])])
        : undefined,
    when,
  );
  // Every month from the first to the last, with how often the word came; and the month it came most.
  const months = useMemo(() => {
    const keys = [...(when?.months.keys() ?? [])].sort();
    if (keys.length === 0) return [];
    const all: [string, number][] = [];
    let [year, month] = (keys[0] as string).split("-").map(Number) as [number, number];
    for (;;) {
      const key = `${year}-${String(month).padStart(2, "0")}`;
      all.push([key, when?.months.get(key) ?? 0]);
      if (key >= (keys.at(-1) as string) || all.length > 1200) break;
      [year, month] = month === 12 ? [year + 1, 1] : [year, month + 1];
    }
    return all;
  }, [when]);
  const peak = months.reduce<[string, number] | undefined>(
    (best, each) => (!best || each[1] > best[1] ? each : best),
    undefined,
  );
  const line = useMemo(
    () =>
      trend(
        months.map(([, n]) => n),
        { width: 330, height: 56, seed: 4 },
      ),
    [months],
  );
  const peakFound = useRead(
    async () =>
      peak && asked
        ? searchFor(`${asked} after:${prior(peak[0])} before:${next(peak[0])}`, "newest", 5)
        : undefined,
    `${asked}|${peak?.[0]}`,
  );
  const sample = useRead(
    async () => (peakFound ? (await journal()).many(peakFound.ids) : undefined),
    peakFound,
  );
  return (
    <>
      <div className="search-field">
        <label htmlFor="lens" className="visually-hidden">
          A word
        </label>
        <input
          id="lens"
          type="search"
          value={word}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="a word"
          onChange={(event) => setWord(event.target.value)}
        />
      </div>
      <p className="quiet" role="status" key={`${asked}|${when?.total}`}>
        {asked && when
          ? when.total === 0
            ? `“${asked}” is nowhere yet.`
            : `“${asked}” is in ${count(when.total)}.`
          : " "}
      </p>
      {when && when.total > 0 && (
        <>
          <figure className="histogram">
            <Ink
              box={[330, 60]}
              size={330}
              weight={1.4}
              label={`How often “${asked}” came, month by month`}
            >
              <path d={line} />
            </Ink>
            <figcaption>
              <span>{months[0]?.[0]}</span>
              {peak && (
                <span>{`most in ${MONTHS[Number(peak[0].slice(5)) - 1]} ${peak[0].slice(0, 4)}`}</span>
              )}
              <span>{months.at(-1)?.[0]}</span>
            </figcaption>
          </figure>
          <section className="result-year" aria-label="The first and the last">
            <h2>First, and last</h2>
            <Thoughts rows={ends?.sort((a, b) => (a.written_at < b.written_at ? -1 : 1))} />
          </section>
          {peak && (
            <section className="result-year" aria-label="Its peak">
              <h2>
                {`${MONTHS[Number(peak[0].slice(5)) - 1]} ${peak[0].slice(0, 4)}`}{" "}
                <span className="margin-count">{count(peak[1])}</span>
              </h2>
              <Thoughts rows={sample} />
            </section>
          )}
        </>
      )}
    </>
  );
}
/** The last day of the month before `YYYY-MM`, and the first of the month after, for `after:` and `before:`. */
const prior = (month: string) => {
  const [year, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, m - 1, 0)).toISOString().slice(0, 10);
};
const next = (month: string) => {
  const [year, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 10);
};

function Sketchbook() {
  const found = useRead(() => searchFor("has:sketch", "newest", 600));
  const rows = useRead(async () => (found ? (await journal()).many(found.ids) : undefined), found);
  const years = new Map<string, ThoughtRow[]>();
  for (const row of rows ?? [])
    years.set(row.local_date.slice(0, 4), [...(years.get(row.local_date.slice(0, 4)) ?? []), row]);
  return (
    <>
      {found?.total === 0 && <p className="sheet-said">No drawings yet.</p>}
      {[...years].map(([year, drawn]) => (
        <section key={year} className="result-year" aria-label={year}>
          <h2>
            {year}{" "}
            <span className="margin-count">
              {drawn.length === 1 ? "1 drawing" : `${drawn.length} drawings`}
            </span>
          </h2>
          <ul className="contact-sheet">
            {drawn.map((row) => (
              <li key={row.id}>
                <a href={`/t/${row.id}`} aria-label={`The drawing of ${dayWords(row.local_date)}`}>
                  <Drawn id={row.sketch_id as string} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function Threads() {
  const chains = useRead(() => threads());
  return (
    <>
      {chains?.length === 0 && (
        <Empty icon="loops" title="No thought answers an earlier one yet." wash={0}>
          Reply to a thought from its page, and the two are tied together here.
        </Empty>
      )}
      {chains?.map((chain) => (
        <section
          key={chain[0]?.id}
          className="thread"
          aria-label={`A thread of ${count(chain.length)}`}
        >
          <p className="quiet">{`${count(chain.length)}, from ${dayWords(chain[0]!.local_date)} to ${dayWords(chain.at(-1)!.local_date)}`}</p>
          <Thoughts rows={chain} />
        </section>
      ))}
    </>
  );
}

function Echoes() {
  const [id, setId] = useState<string>();
  useEffect(() => setId(new URLSearchParams(location.search).get("of") ?? undefined), []);
  // The thought, and the others like it: the same words (its three longest), the same place,
  // the same hour. All of it is read before any of it is drawn, so that it arrives in one piece.
  const found = useRead(async () => {
    if (!id) return undefined;
    const store = await journal();
    const of = await store.get(id);
    if (!of) return null;
    const names = await placeNames();
    const words = [...new Set(tokens(of.body))]
      .filter((word) => word.length >= 5)
      .sort((a, b) => b.length - a.length)
      .slice(0, 3);
    const place = of.place_id ? names.get(of.place_id) : undefined;
    const hour = Number(
      new Date(of.written_at).toLocaleString("en-GB", {
        hour: "numeric",
        hour12: false,
        timeZone: of.tz,
      }),
    );
    const asks: [title: string, query: string][] = [
      ...words.map((word): [string, string] => [`the word “${word}”`, word]),
      ...(place ? [[`at ${place}`, `at:"${place}"`] as [string, string]] : []),
      [`at ${hour}:00`, `hour:${hour}`],
    ];
    const echoes = await Promise.all(
      asks.map(async ([title, query]) => {
        const answer = await searchFor(query, "best", 7);
        const rows = (await store.many(answer.ids.filter((other) => other !== id))).slice(0, 6);
        return { title, query, others: answer.total - 1, rows };
      }),
    );
    return { of: [of], echoes: echoes.filter((echo) => echo.others > 0) };
  }, id);
  return (
    <>
      {found === null && <p className="sheet-said">That thought is not on this device.</p>}
      {found && <Thoughts rows={found.of} />}
      {found?.echoes.map(({ title, query, others, rows }) => (
        <section key={query} className="result-year" aria-label={`Others ${title}`}>
          <h2>
            {`Others ${title}`} <span className="margin-count">{count(others)}</span>
          </h2>
          <Thoughts rows={rows} />
          <p>
            <Link className="chip" href={search(query)} prefetch={false}>
              all of them
            </Link>
          </p>
        </section>
      ))}
    </>
  );
}

const ROOMS: Record<Door, () => ReactNode> = {
  today: OnThisDay,
  riffle: Riffle,
  places: Places,
  clock: Clock,
  index: Contents_,
  word: WordLens,
  sketches: Sketchbook,
  threads: Threads,
  echoes: Echoes,
  constellation: () => (
    <Suspense fallback={null}>
      <Constellation />
    </Suspense>
  ),
};

export function Explore() {
  // Which door is open is in the address, read once the page is there.
  const [door, setDoor] = useState<Door | null>();
  useEffect(() => {
    const asked = new URLSearchParams(location.search).get("door");
    // The names of the owner's places first: every door draws thoughts with them.
    void placeNames().then(() => setDoor(asked && asked in ROOMS ? (asked as Door) : null));
  }, []);
  // The constellation's door is there when meaning is on.
  const [meaning, setMeaning] = useState(false);
  useEffect(() => {
    void journal()
      .then((store) => store.settings())
      .then((settings) => setMeaning(settings.meaning));
  }, []);
  const Room = door ? ROOMS[door] : undefined;
  const title =
    door === "echoes"
      ? "Echoes"
      : door === "constellation"
        ? "Constellation"
        : (DOORS.find(([key]) => key === door)?.[1] ?? "Explore");
  return (
    <div className="explore" data-door={door ?? ""}>
      <h1 className="screen-title">{title}</h1>
      {door && (
        <p className="search-back">
          <a className="chip back" href="/explore">
            Explore
          </a>
        </p>
      )}
      {door === null && (
        <ul className="doors">
          {[
            ...DOORS,
            ...(meaning
              ? ([
                  [
                    "constellation",
                    "Constellation",
                    "every thought a point, near the thoughts it is like",
                    "star-cluster",
                  ],
                ] as const)
              : []),
          ].map(([key, name, words, icon], i) => (
            <li key={key} style={{ "--wash": `var(--wash-${i % 5})` } as CSSProperties}>
              {/* The card is the link: the link is its title, stretched over all of it, and the
                  line under the title describes it. */}
              <span className="door-art" aria-hidden="true">
                <Doodle name={icon} seed={i + 31} tool="ink" size={44} />
              </span>
              <a
                className="door-name"
                href={`/explore?door=${key}`}
                aria-describedby={`door-${key}-words`}
              >
                {name}
              </a>
              <span className="quiet" id={`door-${key}-words`}>
                {words}
              </span>
            </li>
          ))}
        </ul>
      )}
      {Room && <Room />}
    </div>
  );
}
