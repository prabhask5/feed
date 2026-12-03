// A thought on the page, and the things printed and drawn around it. What is drawn beside a
// thought is chosen by the hash of its id, so it always looks the same.
import { memo, type ReactNode, type Ref } from "react";
import {
  brush,
  hash,
  line,
  moonPhase,
  ORNAMENTS,
  stamp,
  type StampShape,
  weather as weatherGlyph,
} from "@feed/paper";
import { temperature } from "@feed/shared/weather";
import { type Thought } from "@feed/shared";
import { tagSpans } from "@feed/shared/tags";
import { Doodle, dressSlips, Ink, Moon, once, prepareDoodle } from "@/components/paper/ink";
import { cityOf, clockTime, count, dayTitle, MONTHS, stampDate } from "@/lib/demo/words";
import { LOOK } from "@/lib/look";
import { prepareSketch, SketchArt } from "./sketch";

// Wherever a thought is drawn, a slip or a thread may be: their shapes are made once, here.
dressSlips();

/** Doodles that suit a margin: the small, quiet ones. */
const MARGIN = ORNAMENTS.filter(
  (name) =>
    !["dots", "hatch-patch", "question", "cross", "check", "tally", "circled"].includes(name),
);

/** The text of a thought: `*emphasis*` gets a pencil underline, `#tags` the red pencil. */
function Body({
  text,
  find,
  found,
}: {
  text: string;
  find?: string;
  /** The stretches of the text that answered a search (spec 11). */
  found?: readonly (readonly [start: number, end: number])[];
}) {
  // What is marked, and where: tags by the rule the whole journal shares (a `#` in a link is
  // not a tag), emphasis between two stars on one line, and the words that were searched for.
  // Everything else is text, whatever it looks like.
  const marks: [start: number, end: number, kind: "tag" | "em" | "found"][] = tagSpans(text).map(
    ([start, end]) => [start, end, "tag"],
  );
  // (Stars with a space inside them are arithmetic, or a list, and stay as they are.)
  for (const match of text.matchAll(/\*[^\s*](?:[^*\n]*[^\s*])?\*/g))
    marks.push([match.index, match.index + match[0].length, "em"]);
  if (find) {
    const found = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
    for (const match of text.matchAll(found)) {
      if (match[0]) marks.push([match.index, match.index + match[0].length, "found"]);
    }
  }
  // What a search found comes first where it overlaps a tag or an emphasis: it is what was asked for.
  for (const [start, end] of found ?? []) marks.push([start, end, "found"]);
  marks.sort((a, b) => a[0] - b[0] || Number(b[2] === "found") - Number(a[2] === "found"));
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const [start, end, kind] of marks) {
    // A mark inside another (a tag between stars) is left to the one that came first.
    if (start < at) continue;
    if (start > at) pieces.push(text.slice(at, start));
    const piece = text.slice(start, end);
    if (kind === "tag") {
      pieces.push(
        <span key={start} className="tag">
          {piece}
        </span>,
      );
    } else if (kind === "em") pieces.push(<em key={start}>{piece.slice(1, -1)}</em>);
    else {
      pieces.push(
        <mark key={start} className="swiped">
          {piece}
        </mark>,
      );
    }
    at = end;
  }
  if (at < text.length) pieces.push(text.slice(at));
  return <p className="body">{pieces}</p>;
}

/** The size of a stamp around a text, and how it was pressed. Kept once made. */
function pressOf(text: string, seed: number, shape: StampShape, size: number) {
  const round = shape === "circle";
  const width = round ? 66 : Math.round(text.length * LOOK.stampAdvance * size * 1.1 + 22);
  const height = round ? 66 : Math.round(size * 2.1);
  const press = once(`stamp|${shape}|${width}|${height}|${seed}`, () =>
    stamp(shape, width, height, seed),
  );
  return { round, width, height, press };
}

/** A rubber stamp around a line of text. */
export function StampMark({
  text,
  seed,
  shape = "rectangle",
  size = 11,
  pressed = false,
}: {
  text: string;
  seed: number;
  shape?: StampShape;
  size?: number;
  pressed?: boolean;
}) {
  const { round, width, height, press } = pressOf(text, seed, shape, size);
  const [first, ...rest] = round ? text.split("\n") : [text];
  return (
    <span
      className={`stamp stamp-${shape} inked inked-${press.ink}${pressed ? " pressed" : ""}`}
      style={{
        width,
        height,
        fontSize: size,
        transform: `translate(${press.dx}px, ${press.dy}px) rotate(${press.turn}deg)`,
      }}
    >
      <Ink box={[round ? width + 54 : width, height]} weight={1.4} className="stamp-frame">
        <path d={press.frame} />
      </Ink>
      <span className="stamp-text">
        {first}
        {rest.map((part) => (
          <span key={part}>{part}</span>
        ))}
      </span>
    </span>
  );
}

const WEATHER_WORDS = {
  clear: "clear",
  cloud: "cloudy",
  rain: "rain",
  snow: "snow",
  storm: "a storm",
  fog: "fog",
  wind: "windy",
};

/** The weather beside a stamp: a small drawn glyph and the temperature. */
function WeatherMark({
  weather,
  seed,
}: {
  weather: NonNullable<Thought["weather"]>;
  seed: number;
}) {
  // The toolkit has no storm of its own yet: it is drawn as rain.
  const glyph = weather.kind === "storm" ? "rain" : weather.kind;
  const degrees =
    weather.temp_c === null
      ? ""
      : temperature(
          weather.temp_c,
          typeof navigator === "undefined" ? "en-GB" : navigator.language,
        );
  return (
    <span
      className="weather-mark"
      role="img"
      aria-label={[WEATHER_WORDS[weather.kind], degrees].filter(Boolean).join(", ")}
    >
      <Ink box={[100, 100]} size={22} weight={4.5}>
        <path
          d={once(`weather|${glyph}|${seed % 3}`, () => weatherGlyph(glyph, seed % 3, "ink"))}
        />
      </Ink>
      {degrees}
    </span>
  );
}

const labelOf = (thought: Thought) => {
  const time = clockTime(thought.writtenAt, thought.tz);
  return thought.place ? `${time} · ${thought.place.toUpperCase()}` : time;
};
const markOf = (seed: number) =>
  once(`mark|${seed}`, () =>
    brush(
      [
        [5, 2],
        [4 + (seed % 3), 22],
        [5, 42],
      ],
      { seed, width: 5, taper: 0.3, roughness: 1.4 },
    ),
  );
const doodleOf = (seed: number) =>
  seed % LOOK.doodleEvery === 0 ? MARGIN[(seed >>> 8) % MARGIN.length] : undefined;

/**
 * Draws what a thought will need before it is on screen: its mark, its stamp, its doodle and
 * its sketch are made once and kept, so that a thought scrolling into view costs no drawing.
 */
export function prepare(thought: Thought, own = false): void {
  const seed = hash(thought.id);
  markOf(seed);
  pressOf(labelOf(thought), seed, "rectangle", 11);
  const doodle = doodleOf(seed);
  if (doodle) prepareDoodle(doodle, seed, LOOK.tool);
  // (The journal's own sketches are read in a worker when they are drawn.)
  if (thought.sketchId && !own) prepareSketch(thought.sketchId);
}

interface ThoughtProps {
  thought: Thought;
  /** The first words of the thought this one answers. */
  answering?: string;
  /** The words of the card it was written under, shown faintly above it. */
  prompted?: string;
  /** Just stamped: the stamp presses in. */
  fresh?: boolean;
  find?: string;
  /** The stretches of the words that answered a search, to be swiped with the marker. */
  marks?: readonly (readonly [number, number])[];
  /** Given, the thought can be opened: it is a link to its own page, and this is called instead of leaving. */
  onOpen?: (id: string) => void;
  /** Draws the thought's sketch. Left out, it is the demo's: composed by the toolkit from its id. */
  sketch?: (id: string) => ReactNode;
  /** Says "ed." in the corner: the thought has been edited. */
  edited?: boolean;
  ref?: Ref<HTMLLIElement>;
}

/** One thought: a charcoal mark, the text, its stamp and now and then a doodle beside it. */
export const ThoughtEntry = memo(function ThoughtEntry({
  thought,
  answering,
  prompted,
  fresh,
  find,
  marks,
  onOpen,
  sketch,
  edited,
  ref,
}: ThoughtProps) {
  const seed = hash(thought.id);
  const doodle = doodleOf(seed);
  return (
    <li
      ref={ref}
      className={`thought${fresh ? " fresh" : ""}`}
      data-thought={thought.id}
      data-day={thought.localDate}
    >
      <Ink box={[10, 44]} size={10} className="mark">
        <path className="filled" d={markOf(seed)} />
      </Ink>
      {onOpen && (
        <a
          className="open"
          href={`/t/${thought.id}`}
          aria-label="Open this thought"
          onClick={(event) => {
            // A click that asks for a new tab or window is the browser's.
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
            event.preventDefault();
            onOpen(thought.id);
          }}
        />
      )}
      {prompted && <p className="answering prompted">{prompted}</p>}
      {answering && <p className="answering">{answering}</p>}
      {thought.body && <Body text={thought.body} find={find} found={marks} />}
      {thought.sketchId &&
        (sketch ? sketch(thought.sketchId) : <SketchArt id={thought.sketchId} />)}
      <div className="thought-foot">
        <StampMark text={labelOf(thought)} seed={seed} pressed={fresh} />
        {thought.weather && <WeatherMark weather={thought.weather} seed={seed} />}
        {thought.afterDark && (
          <span className="after-dark" role="img" aria-label="written after dark">
            <Doodle name="star-outline" seed={seed} tool="ink" size={16} weight={5} />
          </span>
        )}
        {edited && <span className="ed">ed.</span>}
        {doodle && (
          <span className="margin-doodle" style={{ color: `var(--pencil-${seed % LOOK.pencils})` }}>
            <Doodle
              name={doodle}
              seed={seed}
              tool={LOOK.tool}
              size={LOOK.doodleSize}
              weight={3.4}
            />
          </span>
        )}
      </div>
    </li>
  );
});

/** The heading of a day: a wash, its date in the hand face, that night's moon, a postmark. */
export function DayHeader({
  date,
  thoughts,
  night,
}: {
  date: string;
  /** The day's thoughts, as far as they have been read: a place in the list may be empty. */
  thoughts: readonly (Thought | undefined)[];
  night: boolean;
}) {
  const seed = hash(date);
  const places = new Map<string, number>();
  for (const t of thoughts)
    if (t?.place) places.set(cityOf(t.place), (places.get(cityOf(t.place)) ?? 0) + 1);
  const main = [...places].sort((a, b) => b[1] - a[1])[0]?.[0];
  const noon = Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8)),
    12,
  );
  return (
    <header className="day-head">
      <span
        className={`wash wash-${seed % 3}`}
        style={{ ["--wash" as string]: `var(--wash-${seed % LOOK.washes})` }}
      />
      <h2>{dayTitle(date)}</h2>
      <Moon
        phase={moonPhase(noon)}
        seed={seed}
        night={night}
        size={34}
        label="The moon that night"
        className="moon"
      />
      <Ink box={[300, 8]} className="underline" weight={2.6}>
        <path d={once(`rule|${seed}`, () => line([2, 4], [298, 5], { seed, tool: LOOK.tool }))} />
      </Ink>
      {main && (
        <span className="postmark">
          <StampMark
            text={`${main.toUpperCase()}\n${stampDate(date).slice(0, -5)}`}
            seed={seed}
            shape="circle"
            size={9}
          />
        </span>
      )}
    </header>
  );
}

/** A hand-drawn rule with the month's name, where the feed crosses into a month. */
export function MonthRule({ month }: { month: string }) {
  const seed = hash(month);
  const [year, m] = month.split("-").map(Number) as [number, number];
  return (
    <li className="month" aria-label={`${MONTHS[m - 1]} ${year}`}>
      <span>{MONTHS[m - 1]}</span>
      <Ink box={[600, 8]} weight={2.4} className="month-rule">
        <path
          d={once(`month|${seed}`, () =>
            line([2, 4], [598, 4], { seed, tool: LOOK.tool, passes: 1 }),
          )}
        />
      </Ink>
    </li>
  );
}

/** More than a week with nothing written. */
export function QuietGap({ days }: { days: number }) {
  return (
    <li className="gap">
      <span aria-hidden="true">…</span> {count(days)} quiet days
    </li>
  );
}
