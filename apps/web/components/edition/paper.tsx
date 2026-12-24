"use client";

// A day's paper (spec 23).
import { Fragment, memo } from "react";
import { headlineSize, splitThought } from "@feed/shared/edition/headline";
import { type Entry, layOut } from "@feed/shared/edition/paper";
import { sceneOf } from "@feed/shared/edition/scene";
import {
  clock,
  longDate,
  moonName,
  skyLine,
  skyName,
  thoughts,
  weekday,
  where,
} from "@feed/shared/edition/words";
import type { Paper } from "@/lib/edition/read";
import { Drawing } from "./drawing";
import { Nothing, Picture } from "./drawn";
import { Icon, Key, Sheet } from "./parts";

export const byline = (entry: Entry): string =>
  [clock(entry.minutes), entry.place && where(entry.place)].filter(Boolean).join(", ");

const By = ({ entry, waiting }: { entry: Entry; waiting?: boolean }) => (
  // A new line once it has been sent: words that move over are words that moved.
  <p className="byline" key={String(waiting)}>
    {waiting && <span className="waits" role="img" aria-label="Not sent yet" />}
    {byline(entry)}
  </p>
);

export interface PaperProps {
  paper: Paper;
  today: string;
  night: boolean;
  /** Laid out in the shape of a usual day, until its words have been read. */
  guess?: boolean;
  /** Thoughts that have not been sent yet, by their ids. */
  waiting: ReadonlySet<string>;
  onWrite: () => void;
  onPapers: () => void;
  onBack: () => void;
  onStory: (id: string, from: Element) => void;
  onBeneath: (day: string, from: Element) => void;
}

export const PaperSheet = memo(function PaperSheet({
  paper: { day, entries, before },
  today,
  night,
  guess,
  waiting,
  onWrite,
  onPapers,
  onBack,
  onStory,
  onBeneath,
}: PaperProps) {
  const { lead, columns, brief } = layOut(entries);
  const { headline, story } = splitThought(lead?.body ?? "");
  const alone = columns.length === 0;
  const open = (entry: Entry) => ({
    "data-story": entry.id,
    onClick: (event: React.MouseEvent) => onStory(entry.id, event.currentTarget),
  });
  const edition = day !== today ? "Final" : night ? "Night" : "Late";
  return (
    <Sheet
      name="paper"
      label="The paper"
      paper={weekday(day)}
      bar={
        <>
          <Key main onClick={onWrite}>
            <Icon name="pen" />
            Write
          </Key>
          <Key onClick={onPapers}>Papers</Key>
          <Key onClick={onBack}>Back page</Key>
        </>
      }
    >
      <div className="ears">
        <p key={day + (lead?.weather ?? "")}>
          {moonName(day)}
          {lead?.weather && (
            <>
              ,<br />
              {skyName(lead.weather)}
            </>
          )}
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
        <span key={day}>
          {longDate(day)} {day.slice(0, 4)}
        </span>
        <span key={entries.length}>{guess ? "Some thoughts" : thoughts(entries.length)}</span>
      </div>
      {lead ? (
        <div className="front">
          <div>
            {lead.sketch ? (
              <Drawing id={lead.sketch} className="picture" />
            ) : (
              <Picture
                scene={sceneOf(lead)}
                label={`${skyLine(day, lead.weather)}${lead.place ? `, ${where(lead.place)}` : ""}, printed in dots`}
              />
            )}
            {/* Another lead is another element: what was there does not turn into it. */}
            <button type="button" key={lead.id} className="lead" {...open(lead)}>
              {headline && (
                <h3
                  className="headline"
                  data-headline
                  style={{ fontSize: headlineSize(headline.length) + (alone ? 4 : 0) }}
                >
                  {headline}
                </h3>
              )}
              {story && (
                <p className="story-text" {...(headline ? {} : { "data-headline": true })}>
                  {shorten(story)}
                </p>
              )}
              <By entry={lead} waiting={waiting.has(lead.id)} />
            </button>
          </div>
          <div>
            {!alone && (
              <div className={columns.length === 1 ? "columns one" : "columns"}>
                {columns.map((column, i) => (
                  <div key={i}>
                    {/* On a computer the columns stand one under the other, with a rule between. */}
                    {i > 0 && <hr className="between" data-moves="between" />}
                    {column.map((entry, at) => (
                      <Fragment key={entry.id}>
                        {at > 0 && <hr />}
                        <button type="button" className="item" {...open(entry)}>
                          {entry.sketch && <Drawing id={entry.sketch} className="small-drawing" />}
                          <span data-headline>{shorten(entry.body, 420)}</span>
                          <By entry={entry} waiting={waiting.has(entry.id)} />
                        </button>
                      </Fragment>
                    ))}
                  </div>
                ))}
              </div>
            )}
            {brief.length > 0 && (
              <>
                <h3 className="in-brief" data-moves="brief">
                  In brief
                </h3>
                {brief.map((entry) => (
                  <button type="button" key={entry.id} className="brief" {...open(entry)}>
                    {shorten(entry.body, 120)}{" "}
                    <span className="byline">{clock(entry.minutes)}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      ) : (
        <Nothing
          art="today"
          title={day === today ? "Nothing happened today. Yet." : "Nothing happened that day."}
        >
          {day === today ? "The first thing you write is the front page." : undefined}
        </Nothing>
      )}
      {before && (
        <button
          type="button"
          key={before.day + before.count}
          className={`beneath paper-${weekday(before.day)}`}
          data-beneath
          data-moves="beneath"
          data-unprinted
          onClick={(event) => onBeneath(before.day, event.currentTarget)}
        >
          <span>{before.label}</span>
          <span>{thoughts(before.count)}</span>
        </button>
      )}
    </Sheet>
  );
});

/** The first part of a long text, cut between two words. */
function shorten(text: string, most = 210): string {
  return text.length > most + 10 ? `${text.slice(0, most).replace(/\s\S*$/, "")}…` : text;
}

/** What a paper is laid out with until its words have been read: a usual day, and no words. */
export const guessPaper = (day: string): Paper => ({
  day,
  entries: [58, 66, 40, 70, 46].map((letters, i) => ({
    id: `guess-${i}`,
    body: "nnnn ".repeat(letters / 5).trim(),
    day,
    minutes: (20 - i * 3) * 60 + 30,
    writtenAt: -i,
    place: "Home",
    weather: "clear" as const,
    leads: false,
    sketch: null,
  })),
});
