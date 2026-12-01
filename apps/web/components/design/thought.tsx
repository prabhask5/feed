// A thought on the page, and the things printed and drawn around it. What a thought wears is
// chosen by the hash of its id, so it always looks the same.
import { memo, type ReactNode } from "react";
import {
  brush,
  hash,
  line,
  moonPhase,
  ORNAMENTS,
  paperClip,
  stamp,
  staple,
  tape,
  tornEdges,
  wear,
  type StampShape,
} from "@feed/paper";
import { type Thought } from "@feed/shared";
import { Doodle, Ink, Moon, once } from "@/components/paper/ink";
import { cityOf, clockTime, count, dayTitle, MONTHS, stampDate } from "@/lib/demo/words";
import { type Direction } from "./directions";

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
    if (piece.startsWith("#"))
      return (
        <span key={i} className="tag">
          {piece}
        </span>
      );
    if (piece.startsWith("*")) return <em key={i}>{piece.slice(1, -1)}</em>;
    return (
      <mark key={i} className="swiped">
        {piece}
      </mark>
    );
  });
  return <p className="body">{pieces}</p>;
}

/** A rubber stamp around a line of text. */
export function StampMark({
  text,
  seed,
  shape,
  direction,
  size = 11,
  pressed = false,
}: {
  text: string;
  seed: number;
  shape: StampShape;
  direction: Direction;
  size?: number;
  pressed?: boolean;
}) {
  const round = shape === "circle";
  const width = round ? 66 : Math.round(text.length * direction.stampAdvance * size * 1.1 + 22);
  const height = round ? 66 : Math.round(size * 2.1);
  const press = once(`stamp|${shape}|${width}|${height}|${seed}`, () =>
    stamp(shape, width, height, seed),
  );
  const [first, ...rest] = round ? text.split("\n") : [text];
  return (
    <span
      className={`stamp stamp-${shape} inked inked-${press.ink}${pressed ? " pressed" : ""}`}
      style={{
        width,
        height,
        fontSize: size,
        color: `var(--stamp-${seed % direction.stampInks})`,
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

function Attachment({
  kind,
  seed,
  at,
  direction,
}: {
  kind: string;
  seed: number;
  at: number;
  direction: Direction;
}) {
  const turn = ((seed % 9) - 4) * 1.2;
  if (kind === "tape") {
    return (
      <svg
        className="tape"
        viewBox="0 0 84 22"
        width="84"
        height="22"
        aria-hidden="true"
        style={{
          left: `calc(${at * 100}% - 42px)`,
          transform: `rotate(${turn}deg)`,
          color: `var(--tape-${seed % 4})`,
        }}
      >
        <path d={once(`tape|${seed}`, () => tape(84, 22, seed))} fill="currentColor" />
      </svg>
    );
  }
  if (kind === "clip") {
    return (
      <span
        className="clip"
        style={{ left: `calc(${at * 100}% - 11px)`, transform: `rotate(${turn}deg)` }}
      >
        <Ink box={[22, 58]} weight={1.6}>
          <path d={once(`clip|${seed}`, () => paperClip(seed))} />
        </Ink>
      </span>
    );
  }
  if (kind === "pin") {
    return (
      <span
        className="pin"
        style={{ left: `${at * 100}%`, color: `var(--pencil-${seed % direction.pencils})` }}
      />
    );
  }
  if (kind === "staple") {
    return (
      <span
        className="staple"
        style={{ left: `calc(${at * 100}% - 12px)`, transform: `rotate(${turn}deg)` }}
      >
        <Ink box={[24, 4]} weight={1.5}>
          <path d={once(`staple|${seed}`, () => staple(24, seed))} />
        </Ink>
      </span>
    );
  }
  if (kind === "corners") {
    return (
      <>
        <span className="corner corner-tl" />
        <span className="corner corner-br" />
      </>
    );
  }
  return null;
}

interface ThoughtProps {
  thought: Thought;
  direction: Direction;
  /** The first words of the thought this one answers. */
  answering?: string;
  /** Just stamped: the stamp presses in. */
  fresh?: boolean;
  find?: string;
}

/** One thought, as its direction shows it. */
export const ThoughtScrap = memo(function ThoughtScrap({
  thought,
  direction,
  answering,
  fresh,
  find,
}: ThoughtProps) {
  const seed = hash(thought.id);
  const worn = wear(seed, direction.attachments);
  const time = clockTime(thought.writtenAt, thought.tz);
  const label = thought.place ? `${time} · ${thought.place.toUpperCase()}` : time;
  const doodle =
    seed % direction.doodleEvery === 0 ? MARGIN[(seed >>> 8) % MARGIN.length] : undefined;
  const scrap = direction.scraps.length
    ? direction.scraps[Math.floor(worn.variant * direction.scraps.length)]
    : undefined;
  const torn =
    scrap === "lined"
      ? { top: 5 }
      : scrap === "graph"
        ? { left: 4 }
        : scrap === "plain"
          ? { bottom: 5, right: 3 }
          : undefined;
  const clip = torn ? once(`torn|${seed}|${scrap}`, () => tornEdges(seed, torn)) : undefined;

  const drawn = doodle && (
    <span className="margin-doodle" style={{ color: `var(--pencil-${seed % direction.pencils})` }}>
      <Doodle
        name={doodle}
        seed={seed}
        tool={direction.tool}
        size={direction.doodleSize}
        weight={direction.tool === "chalk" ? 3.4 : 2.2}
      />
    </span>
  );
  const inside = (
    <>
      {answering && <p className="answering">{answering}</p>}
      <Body text={thought.body} find={find} />
      <div className="thought-foot">
        <StampMark
          text={label}
          seed={seed}
          shape={direction.stamp}
          direction={direction}
          pressed={fresh}
        />
        {!scrap && drawn}
      </div>
    </>
  );

  return (
    <li
      className={`thought${scrap ? " on-scrap" : ""}${thought.pinned ? " is-pinned" : ""}${fresh ? " fresh" : ""}`}
      style={scrap ? { transform: `rotate(${worn.tilt}deg)` } : undefined}
      data-thought={thought.id}
    >
      {direction.id === "c" && (
        <Ink box={[10, 44]} size={10} className="mark">
          <path
            className="filled"
            d={once(`mark|${seed}`, () =>
              brush(
                [
                  [5, 2],
                  [4 + (seed % 3), 22],
                  [5, 42],
                ],
                { seed, width: 5, taper: 0.3, roughness: 1.4 },
              ),
            )}
          />
        </Ink>
      )}
      {scrap ? (
        <>
          <div className="scrap-shadow" style={{ clipPath: clip }} />
          <div className={`scrap stock stock-${scrap}`} style={{ clipPath: clip }}>
            {inside}
          </div>
          <Attachment kind={worn.attachment} seed={seed} at={worn.at} direction={direction} />
        </>
      ) : (
        inside
      )}
      {scrap && drawn}
    </li>
  );
});

/** The heading of a day: its date in the hand face, that night's moon, and a postmark. */
export function DayHeader({
  date,
  thoughts,
  direction,
  night,
}: {
  date: string;
  thoughts: readonly Thought[];
  direction: Direction;
  night: boolean;
}) {
  const seed = hash(date);
  const places = new Map<string, number>();
  for (const t of thoughts)
    if (t.place) places.set(cityOf(t.place), (places.get(cityOf(t.place)) ?? 0) + 1);
  const main = [...places].sort((a, b) => b[1] - a[1])[0]?.[0];
  const noon = Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8)),
    12,
  );
  return (
    <header className="day-head">
      {direction.washes && (
        <span
          className={`wash wash-${seed % 3}`}
          style={{ ["--wash" as string]: `var(--wash-${seed % 5})` }}
        />
      )}
      <h2 id={`day-${date}`}>{dayTitle(date)}</h2>
      <Moon
        phase={moonPhase(noon)}
        seed={seed}
        night={night}
        size={direction.id === "c" ? 34 : 26}
        label="The moon that night"
        className="moon"
      />
      <Ink box={[300, 8]} className="underline" weight={direction.tool === "chalk" ? 2.6 : 1.4}>
        <path
          d={once(`rule|${seed}`, () => line([2, 4], [298, 5], { seed, tool: direction.tool }))}
        />
      </Ink>
      {main && (
        <span className="postmark">
          <StampMark
            text={`${main.toUpperCase()}\n${stampDate(date).slice(0, -5)}`}
            seed={seed}
            shape="circle"
            direction={direction}
            size={9}
          />
        </span>
      )}
    </header>
  );
}

/** A thin hand-drawn rule with the month's name, where the feed crosses into a month. */
export function MonthRule({ month, direction }: { month: string; direction: Direction }) {
  const seed = hash(month);
  const [year, m] = month.split("-").map(Number) as [number, number];
  return (
    <li className="month" aria-label={`${MONTHS[m - 1]} ${year}`}>
      <span>{MONTHS[m - 1]}</span>
      <Ink box={[600, 8]} weight={direction.tool === "chalk" ? 2.4 : 1.2} className="month-rule">
        <path
          d={once(`month|${seed}`, () =>
            line([2, 4], [598, 4], { seed, tool: direction.tool, passes: 1 }),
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
