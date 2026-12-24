"use client";

// The sheets of The Edition (spec 23), as the pressroom shows them: the blank page, a day's paper,
// a story, the papers so far, and the back page. They are laid out from what they are given.
import { Fragment, type ReactNode, type Ref, useEffect, useRef } from "react";
import {
  type Draw,
  drawingOf,
  drawsWith,
  crossword,
  headlineSize,
  picture,
  type Scene,
  splitThought,
} from "@feed/press";
import { EMPTY_ART } from "./empty-art";
import { CLUES, type Story, YEAR } from "./sample";
import {
  clock,
  dayOfMonth,
  longDate,
  moonName,
  moonOn,
  skyName,
  thoughts,
  weekday,
  weekdayName,
} from "./words";

/** A canvas that is drawn by `make`, and again whenever `subject` changes. */
function Drawn({
  className,
  label,
  subject,
  make,
}: {
  className: string;
  label: string;
  /** What it is a drawing of, in a word: the same word is the same drawing. */
  subject: string;
  make: (canvas: HTMLCanvasElement) => Draw;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(make);
  latest.current = make;
  const drawn = useRef(false);
  useEffect(() => {
    const at = canvas.current;
    if (!at) return;
    drawsWith(at, (on) => latest.current(on));
    const draw = () => {
      drawn.current = true;
      drawingOf(at)?.(1);
    };
    if (drawn.current) return draw();
    // The first time each has a task of its own: a page of them at once would hold the page up.
    const later = setTimeout(draw, 0);
    return () => clearTimeout(later);
  }, [subject]);
  return <canvas ref={canvas} className={className} role="img" aria-label={label} />;
}

export function Picture({ scene, label }: { scene: Scene; label: string }) {
  return (
    <Drawn
      className="picture"
      label={label}
      subject={Object.values(scene).join()}
      make={(canvas) => picture(canvas, scene)}
    />
  );
}

const Rule = () => <div className="double-rule" />;

/** What is said where there is nothing to show, under its own picture. */
export function Nothing({
  art,
  title,
  children,
}: {
  art: keyof typeof EMPTY_ART;
  title: string;
  children?: ReactNode;
}) {
  const Drawing = EMPTY_ART[art];
  return (
    <div className="nothing">
      <Drawing />
      <h2 className="headline">{title}</h2>
      {children && <p className="say">{children}</p>}
    </div>
  );
}

/** A sheet of the stage. The stage decides which one is on show (`hidden` is never set here again). */
function Sheet({
  name,
  label,
  day,
  bar,
  children,
}: {
  name: string;
  label: string;
  day: string;
  bar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className={`view paper-${weekday(day)}`}
      data-view={name}
      aria-label={label}
      hidden={name !== "paper"}
    >
      <div className="scroll" data-scroll>
        <div className="printed" data-body>
          {children}
        </div>
      </div>
      {bar && (
        <div className="bar" data-beside>
          {bar}
        </div>
      )}
    </section>
  );
}

const Pen = () => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 20l1-4.5L16.5 4a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L8.5 19zM14.500 6l3.500 3.500" />
  </svg>
);

const Main = ({ children }: { children: ReactNode }) => (
  <button type="button" className="key main">
    {children}
  </button>
);
const Other = ({ children }: { children: ReactNode }) => (
  <button type="button" className="key">
    {children}
  </button>
);

export function WriteSheet({
  day,
  words,
  count,
  line,
}: {
  day: string;
  words: Ref<HTMLTextAreaElement>;
  /** Filled by the press: the number of today's thoughts, and the quiet line under the page. */
  count: Ref<HTMLSpanElement>;
  line: Ref<HTMLParagraphElement>;
}) {
  return (
    <section
      className={`view write paper-${weekday(day)}`}
      data-view="write"
      aria-label="Write"
      hidden
    >
      <div className="top">
        <p>{longDate(day)}</p>
        <button type="button" className="text-key" aria-label="Open today’s paper">
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" data-paper-icon>
            <path d="M4 4h13v16H6a2 2 0 0 1-2-2zM17 9h3v9a2 2 0 0 1-2 2h-1M7.500 8h6M7.500 12h6M7.500 16h4" />
          </svg>
          <span>
            Paper, <span className="wheel" ref={count} />
          </span>
        </button>
      </div>
      <Rule />
      <div className="blank">
        <textarea
          ref={words}
          aria-label="Your thought"
          placeholder="What’s the news?"
          autoComplete="off"
        />
      </div>
      <p className="quiet-line" ref={line} />
      <button type="button" className="key main">
        Print it
      </button>
    </section>
  );
}

const byline = (story: Story) => `${clock(story.hour, story.minute)}, ${story.where}`;

const sceneOf = (story: Story): Scene => ({
  hour: story.hour + story.minute / 60,
  moon: moonOn(story.day),
  sky: story.sky,
  ground: story.ground,
  seed: story.day + story.ground,
});

/** Two columns of about the same height. */
function columns(stories: Story[]): Story[][] {
  if (stories.length < 2) return [stories];
  const sides: [Story[], Story[]] = [[], []];
  const letters = [0, 0];
  stories.forEach((story, i) => {
    const side = i < 2 ? i : (letters[0] as number) <= (letters[1] as number) ? 0 : 1;
    (sides[side] as Story[]).push(story);
    letters[side] = (letters[side] as number) + 60 + story.text.length;
  });
  return sides;
}

/** How many stories have their words in full; the others are one line each. */
const IN_FULL = 6;

export function PaperSheet({
  day,
  stories,
  before,
  edition,
}: {
  day: string;
  stories: Story[];
  /** The paper that shows under this one. */
  before?: { day: string; label: string; count: number };
  edition: string;
}) {
  const [lead, ...rest] = stories;
  const { headline, story } = splitThought(lead?.text ?? "");
  const guessed = lead?.id.startsWith("guess");
  return (
    <Sheet
      name="paper"
      label="The paper"
      day={day}
      bar={
        <>
          <Main>
            <Pen />
            Write
          </Main>
          <Other>Papers</Other>
          <Other>Back page</Other>
        </>
      }
    >
      <div className="ears">
        <p>
          {moonName(day)},
          <br />
          {skyName[lead?.sky ?? "clear"]}
        </p>
        <h2 className="name">Feed</h2>
        {/* A new element for new words: text that changes in place counts as having moved. */}
        <p key={edition}>
          {edition}
          <br />
          edition
        </p>
      </div>
      <div className="dateline">
        <span>
          {longDate(day)} {day.slice(0, 4)}
        </span>
        <span>{guessed ? "Some thoughts" : thoughts(stories.length)}</span>
      </div>
      {lead ? (
        <>
          <Picture
            scene={sceneOf(lead)}
            label={`${moonName(day)} and ${skyName[lead.sky]}, ${lead.where}, printed in dots`}
          />
          <button type="button" className="lead" data-story={lead.id}>
            {headline && (
              <h3
                className="headline"
                data-headline
                style={{ fontSize: headlineSize(headline.length) + (rest.length ? 0 : 4) }}
              >
                {headline}
              </h3>
            )}
            {story && <p className="story-text">{story}</p>}
            <p className="byline">{byline(lead)}</p>
          </button>
          {rest.length > 0 && (
            <div className={rest.length === 1 ? "columns one" : "columns"}>
              {columns(rest.slice(0, IN_FULL)).map((column, i) => (
                <div key={i}>
                  {column.map((item, at) => (
                    <Fragment key={item.id}>
                      {at > 0 && <hr />}
                      <button type="button" className="item" data-story={item.id}>
                        <span data-headline>{item.text}</span>
                        <p className="byline">{byline(item)}</p>
                      </button>
                    </Fragment>
                  ))}
                </div>
              ))}
            </div>
          )}
          {rest.length > IN_FULL && (
            <>
              <h3 className="in-brief">In brief</h3>
              {rest.slice(IN_FULL).map((item) => (
                <button type="button" key={item.id} className="brief" data-story={item.id}>
                  {item.text} <span className="byline">{clock(item.hour, item.minute)}</span>
                </button>
              ))}
            </>
          )}
        </>
      ) : (
        <Nothing art="today" title="Nothing happened today. Yet.">
          The first thing you write is the front page.
        </Nothing>
      )}
      {before && (
        <button
          type="button"
          className={`beneath paper-${weekday(before.day)}`}
          data-beneath
          data-unprinted
        >
          <span>{before.label}</span>
          <span>{thoughts(before.count)}</span>
        </button>
      )}
    </Sheet>
  );
}

export function StorySheet({ story }: { story: Story }) {
  const { headline, story: rest } = splitThought(story.text);
  const facts = [
    ["Printed", longDate(story.day)],
    ["Sky", `${moonName(story.day)}, ${skyName[story.sky]}`],
    ["Length", `${story.text.split(/\s+/).length} words`],
  ] as const;
  return (
    <Sheet
      name="story"
      label="A story"
      day={story.day}
      bar={
        <>
          <Main>Edit</Main>
          <Other>Make it the lead</Other>
        </>
      }
    >
      <div className="top" data-beside>
        <button type="button" className="text-key">
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          Today
        </button>
      </div>
      <div data-beside>
        <Rule />
      </div>
      <h2
        className={headline ? "headline whole" : "story-text whole"}
        data-headline
        style={headline ? { fontSize: headlineSize(headline.length) + 2 } : undefined}
      >
        {headline || rest}
      </h2>
      {headline && rest && (
        <p className="story-text" data-beside>
          {rest}
        </p>
      )}
      <p className="byline large" data-beside>
        {byline(story)}
      </p>
      <dl className="facts">
        {facts.map(([name, value]) => (
          <div key={name} data-beside>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}

export function PapersSheet({ today, stories }: { today: string; stories: Story[] }) {
  const days = [...new Set(stories.map((s) => s.day))].sort().reverse();
  return (
    <Sheet
      name="papers"
      label="The papers"
      day={today}
      bar={
        <>
          <Main>
            <Pen />
            Write
          </Main>
          <Other>Today</Other>
          <Other>Back page</Other>
        </>
      }
    >
      <div className="top">
        <h2 className="title">Papers</h2>
      </div>
      <div className="find" data-solid>
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.500 4.500" />
        </svg>
        Find a story
      </div>
      {days.length === 0 && (
        <Nothing art="papers" title="No papers so far.">
          Every day you write becomes one, and lands here.
        </Nothing>
      )}
      {days.length > 0 && (
        <div className="month">
          <h3>December</h3>
          <span>{stories.length} thoughts</span>
        </div>
      )}
      <div className="tiles">
        {days.map((day) => {
          const its = stories.filter((s) => s.day === day);
          return (
            <button
              type="button"
              key={day}
              className={`tile paper-${weekday(day)}`}
              data-day={day}
              data-pile={Math.min(3, its.length)}
              data-solid
              aria-label={`${longDate(day)}, ${thoughts(its.length)}`}
            >
              <b>
                {dayOfMonth(day)}
                <small>{weekdayName(day).slice(0, 3)}</small>
              </b>
              <span>{its.at(-1)?.text}</span>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

const WRITTEN_DAYS = YEAR.filter((square) => square !== "quiet").length;

export function BackSheet({ today }: { today: string }) {
  return (
    <Sheet
      name="back"
      label="The back page"
      day={today}
      bar={
        <>
          <Main>
            <Pen />
            Write
          </Main>
          <Other>Papers</Other>
          <Other>Front page</Other>
        </>
      }
    >
      <div className="top back-top">
        <h2 className="title">The back page</h2>
        <p>{today.slice(0, 4)}</p>
      </div>
      <Rule />
      <p className="say">
        Your year as a crossword. White squares are the {WRITTEN_DAYS} days you wrote. Black ones
        kept quiet.
      </p>
      <Drawn
        className="crossword"
        label={`The year in squares: ${WRITTEN_DAYS} days written`}
        subject={today}
        make={(canvas) => crossword(canvas, YEAR)}
      />
      <p className="note">Press a white square to open that day.</p>
      {CLUES.map(([clue, answer, count], i) => (
        <div className="clue" key={clue}>
          {i + 1}. {clue}
          <span>
            <span
              className="boxes"
              role="img"
              aria-label={count ? answer : `${answer.length} letters`}
            >
              {[...answer.toUpperCase()].map((letter, at) => (
                <i key={at} data-solid>
                  {count && letter}
                </i>
              ))}
            </span>
            <em>{count}</em>
          </span>
        </div>
      ))}
    </Sheet>
  );
}
