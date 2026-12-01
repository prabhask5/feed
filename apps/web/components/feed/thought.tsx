// A thought on the page, and the things printed and drawn around it. What is drawn beside a
// thought is chosen by the hash of its id, so it always looks the same.
import { memo, type ReactNode, type Ref } from "react";
import { brush, hash, line, moonPhase, ORNAMENTS, stamp, type StampShape } from "@feed/paper";
import { type Thought } from "@feed/shared";
import { Doodle, Ink, Moon, once, prepareDoodle } from "@/components/paper/ink";
import { cityOf, clockTime, count, dayTitle, MONTHS, stampDate } from "@/lib/demo/words";
import { LOOK } from "@/lib/look";
import { prepareSketch, SketchArt } from "./sketch";

/** Doodles that suit a margin: the small, quiet ones. */
const MARGIN = ORNAMENTS.filter(
  (name) =>
    !["dots", "hatch-patch", "question", "cross", "check", "tally", "circled"].includes(name),
);

/** The text of a thought: `*emphasis*` gets a pencil underline, `#tags` the red pencil. */
function Body({ text, find }: { text: string; find?: string }) {
  const pattern = find
    ? new RegExp(
        `(\\*[^*\\n]+\\*|#[\\p{L}\\p{N}_]+|${find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
        "giu",
      )
    : /(\*[^*\n]+\*|#[\p{L}\p{N}_]+)/gu;
  const pieces: ReactNode[] = text.split(pattern).map((piece, i) => {
    if (i % 2 === 0) return piece;
    if (piece.startsWith("#")) {
      return (
        <span key={i} className="tag">
          {piece}
        </span>
      );
    }
    if (piece.startsWith("*")) return <em key={i}>{piece.slice(1, -1)}</em>;
    return (
      <mark key={i} className="swiped">
        {piece}
      </mark>
    );
  });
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
export function prepare(thought: Thought): void {
  const seed = hash(thought.id);
  markOf(seed);
  pressOf(labelOf(thought), seed, "rectangle", 11);
  const doodle = doodleOf(seed);
  if (doodle) prepareDoodle(doodle, seed, LOOK.tool);
  if (thought.sketchId) prepareSketch(thought.sketchId);
}

interface ThoughtProps {
  thought: Thought;
  /** The first words of the thought this one answers. */
  answering?: string;
  /** Just stamped: the stamp presses in. */
  fresh?: boolean;
  find?: string;
  ref?: Ref<HTMLLIElement>;
}

/** One thought: a charcoal mark, the text, its stamp and now and then a doodle beside it. */
export const ThoughtEntry = memo(function ThoughtEntry({
  thought,
  answering,
  fresh,
  find,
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
      {answering && <p className="answering">{answering}</p>}
      {thought.body && <Body text={thought.body} find={find} />}
      {thought.sketchId && <SketchArt id={thought.sketchId} />}
      <div className="thought-foot">
        <StampMark text={labelOf(thought)} seed={seed} pressed={fresh} />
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
