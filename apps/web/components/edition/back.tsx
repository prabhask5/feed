"use client";

// The back page (spec 23): the year as a crossword, and three clues.
import { memo, useRef, useState } from "react";
import { solve } from "@feed/press";
import { type BackPage, ENOUGH } from "@feed/shared/edition/back-page";
import { longDate, number, weekday } from "@feed/shared/edition/words";
import { dateOfDay, dayNumber } from "@feed/shared/time";
import { Crossword, Nothing } from "./drawn";
import { Icon, Key, Rule, Sheet } from "./parts";

const ACROSS = 21;

export interface BackProps {
  /** Not counted yet: the grid of the year, with nothing in it. */
  page?: BackPage;
  year: number;
  today: string;
  /** There is a year to go to when the year is pressed. */
  onYear?: () => void;
  onWrite: () => void;
  onPapers: () => void;
  onFront: () => void;
  onDay: (day: string) => void;
}

/** How many squares a year has so far, or had. */
const lengthOf = (year: number, today: string) =>
  Math.min(dayNumber(`${year}-12-31`), dayNumber(today)) - dayNumber(`${year}-01-01`) + 1;

export const BackSheet = memo(function BackSheet({
  page,
  year,
  today,
  onYear,
  onWrite,
  onPapers,
  onFront,
  onDay,
}: BackProps) {
  /** The square under the pointer, or the one the keys are at. */
  const [at, setAt] = useState<number>();
  const count = lengthOf(year, today);
  const dayAt = (i: number) => dateOfDay(dayNumber(`${year}-01-01`) + i);
  const isToday = (i: number) => dayAt(i) === today;
  const squares = Array.from({ length: Math.max(0, count) }, (_, i) =>
    isToday(i) ? "today" : (page?.squares[i] ?? "quiet"),
  );
  const early = page !== undefined && page.thoughts < ENOUGH;
  const said = (i: number) =>
    `${longDate(dayAt(i))}${isToday(i) ? ", today" : page?.squares[i] === "written" ? "" : ". A quiet day"}`;
  const open = (i: number | undefined) => {
    if (i !== undefined && (page?.squares[i] === "written" || isToday(i))) onDay(dayAt(i));
  };
  const under = (event: React.MouseEvent<HTMLElement>): number | undefined => {
    const box = event.currentTarget.getBoundingClientRect();
    const side = box.width / ACROSS;
    const i =
      Math.floor((event.clientY - box.top) / side) * ACROSS +
      Math.min(ACROSS - 1, Math.floor((event.clientX - box.left) / side));
    return i >= 0 && i < squares.length ? i : undefined;
  };
  const now = Math.min(at ?? squares.length - 1, squares.length - 1);
  return (
    <Sheet
      name="back"
      label="The back page"
      paper={weekday(today)}
      bar={
        <>
          <Key main onClick={onWrite}>
            <Icon name="pen" />
            Write
          </Key>
          <Key onClick={onPapers}>Papers</Key>
          <Key onClick={onFront}>Front page</Key>
        </>
      }
    >
      <div className="back-top">
        <h2 className="title">The back page</h2>
        {onYear ? (
          <button
            type="button"
            className="text-key"
            onClick={onYear}
            aria-label={`${year}. Another year`}
          >
            {year}
          </button>
        ) : (
          <p>{year}</p>
        )}
      </div>
      <Rule />
      {early ? (
        <Nothing key={page.thoughts} art="clues" title="Too early for a crossword.">
          Come back when you have written ten thoughts.{" "}
          {page.thoughts > 0 && `${number(page.thoughts)} so far.`}
        </Nothing>
      ) : (
        <div className="year">
          <div>
            <p className="say">
              {year === Number(today.slice(0, 4)) ? "Your year" : year} as a crossword. White
              squares are the {page?.written ?? "many"} days you wrote. Black ones kept quiet.
            </p>
            <div
              className="year-grid"
              role="slider"
              tabIndex={0}
              aria-label={`The year in squares: ${page?.written ?? "no"} days written`}
              aria-valuemin={0}
              aria-valuemax={squares.length - 1}
              aria-valuenow={now}
              aria-valuetext={said(now)}
              onClick={(event) => open(event.detail === 0 ? now : under(event))}
              onPointerMove={(event) => event.pointerType === "mouse" && setAt(under(event))}
              onPointerLeave={() => setAt(undefined)}
              onBlur={() => setAt(undefined)}
              onKeyDown={(event) => {
                const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -ACROSS, ArrowDown: ACROSS }[
                  event.key
                ];
                if (by !== undefined) {
                  event.preventDefault();
                  event.stopPropagation();
                  setAt(Math.max(0, Math.min(squares.length - 1, now + by)));
                } else if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  open(now);
                }
              }}
            >
              <Crossword squares={squares} />
              {at !== undefined && (
                <i
                  className="square-at"
                  style={{
                    transform: `translate(${(at % ACROSS) * 100}%,${Math.floor(at / ACROSS) * 100}%)`,
                  }}
                />
              )}
            </div>
            <p className="note" key={at}>
              {at === undefined ? "Press a white square to open that day." : said(at)}
            </p>
          </div>
          <div>
            {(page?.clues ?? WAITING).map((clue, i) => (
              <ClueLine key={`${year}${clue.clue}`} clue={clue} at={i} open={i < 2} />
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
});

/** The shape of three clues, while the year is being counted. */
const WAITING = [
  { clue: "The busiest day of the week", answer: "SATURDAY", note: "" },
  { clue: "The hour of the day", answer: "ELEVEN", note: "" },
  { clue: "Where most of it happens", answer: "HOME", note: "" },
];

function ClueLine({
  clue: { clue, answer, note },
  at,
  open,
}: {
  clue: { clue: string; answer: string; note: string };
  at: number;
  open: boolean;
}) {
  const [solved, setSolved] = useState(open);
  const line = useRef<HTMLButtonElement>(null);
  const press = () => {
    setSolved(!solved);
    const button = line.current;
    if (!solved && button)
      requestAnimationFrame(
        () => void solve([...button.querySelectorAll(".boxes b")], button.querySelector("em")),
      );
  };
  const letters = answer.replace(/ /g, "").length;
  return (
    <button
      type="button"
      ref={line}
      className="clue"
      aria-expanded={solved}
      data-solved={solved || undefined}
      onClick={press}
    >
      {at + 1}. {clue}
      <span>
        <span
          className={answer.length > 9 ? "boxes long" : "boxes"}
          role="img"
          aria-label={solved ? answer.toLowerCase() : `${letters} letters`}
        >
          {[...answer].map((letter, i) => (
            <i
              key={i}
              className={letter === " " ? "gap" : undefined}
              data-solid={letter === " " ? undefined : true}
            >
              <b>{letter}</b>
            </i>
          ))}
        </span>
        <em>{note}</em>
      </span>
    </button>
  );
}
