"use client";

// A thought on its own (spec 23): all of it, what was noted when it was printed, and the three
// things that can be done with it.
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Correction } from "@feed/local";
import { headlineSize, splitThought } from "@feed/shared/edition/headline";
import { clock, longDate, number, skyLine, weekday } from "@feed/shared/edition/words";
import { wallTime } from "@feed/shared/time";
import type { Told } from "@/lib/edition/read";
import { Drawing } from "./drawing";
import { Icon, Key, Rule, Sheet, TextKey } from "./parts";
import { journal } from "@/lib/client/journal";
import { settle } from "@/lib/edition/settle";
import { byline } from "./paper";

/** Keeps what is written, or lets go of it: the app may be closed on it, or locked. */
const keep = (id: string, correction?: Correction) =>
  void journal().then((store) => store.keepCorrection(id, correction));

/**
 * Gives a field the cursor where it can be seen, and leaves the page where it is: at the end of its
 * words, or where those are longer than the page, before a word that is on it.
 */
const begin = (field: HTMLTextAreaElement) => {
  const scroll = field.closest("[data-scroll]") as Element;
  const [was, box, page] = [
    scroll.scrollTop,
    field.getBoundingClientRect(),
    scroll.getBoundingClientRect(),
  ];
  const foot = scroll.nextElementSibling?.getBoundingClientRect().top ?? page.bottom;
  let at = field.value.length;
  if (box.bottom > foot) {
    const above = was > 0 ? (page.top + (foot - page.top) * 0.3 - box.top) / box.height : 0;
    at = above > 0 ? field.value.indexOf(" ", Math.floor(at * above)) + 1 : 0;
  }
  field.focus({ preventScroll: true });
  field.setSelectionRange(at, at);
  scroll.scrollTop = was;
};

/** How far down the story is, and how much of its words is above the page. */
const whereRead = () => {
  const scroll = document.querySelector('.stage > [data-view="story"] [data-scroll]') as Element;
  const parts = [...scroll.querySelectorAll(".whole, .whole + .story-text")].map((each) =>
    each.getBoundingClientRect(),
  );
  const [head, foot] = [parts[0]?.top ?? 0, parts.at(-1)?.bottom ?? 0];
  const through = (scroll.getBoundingClientRect().top - head) / (foot - head || 1);
  return { top: scroll.scrollTop, through: Math.min(1, through) };
};

interface StoryProps {
  told: Told;
  today: string;
  /** What the way back is called. */
  back: string;
  /** Whether it is the one that leads its day now. */
  leading: boolean;
  onBack: () => void;
  /** Prints new words over the old ones. Resolves when they are there. */
  onCorrect: (body: string, on: number, close: () => void) => Promise<void>;
  onLead: () => void;
  onThrowAway: () => void;
  /** Reads the earlier versions, from the server if they are not here. */
  onVersions: () => Promise<boolean>;
}

/** "at 11:02 pm" today, "on 24 December" on another day; of a story of another day, "today at 11:02 pm". */
function when(iso: string, today: string, day = today): string {
  const { date, minutes } = wallTime(
    Date.parse(iso),
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  if (date === today) return `${day === today ? "" : "today "}at ${clock(minutes)}`;
  return `on ${longDate(date).split(", ")[1]}`;
}

export const StorySheet = memo(function StorySheet({
  told: { entry, row, revisions, refused, begun: kept },
  today,
  back,
  leading,
  onBack,
  onCorrect,
  onLead,
  onThrowAway,
  onVersions,
}: StoryProps) {
  // A correction that Feed was closed on goes on where it was.
  const [editing, setEditing] = useState(kept !== undefined);
  const [versions, setVersions] = useState<"closed" | "open" | "away">("closed");
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const printing = useRef(false);
  /** How far down the page was, and through its words, when their correction was begun. */
  const read = useRef<{ top: number; through: number }>(undefined);
  /** The words as they were when their correction was begun: others may come from another device. */
  const begun = useRef({ body: row.body, revision: kept?.revision ?? row.revision });
  const { id } = row;
  /** What the field begins with. */
  const first = useRef(kept?.body ?? row.body);
  const leaveIt = () => {
    keep(row.id);
    setEditing(false);
  };
  const { headline, story } = splitThought(entry.body);
  const size = headline ? headlineSize(headline.length) + 2 : 22;
  // When it was corrected is known with the version that was replaced last. Another device's come when
  // they are asked for: at once, since the story says when.
  const last = revisions.find((each) => each.revision === row.revision - 1);
  const corrected = last ? ` ${when(last.replaced_at, today, entry.day)}` : "";
  const isTold = row.revision === 1 || last !== undefined;
  useEffect(() => {
    if (!isTold) void onVersions();
  }, [isTold, row.id, onVersions]);

  // The field is as tall as its words, before it is seen.
  useLayoutEffect(() => {
    const at = document.querySelector('.stage > [data-view="story"]');
    const leave = () => {
      if (field.current) keep(id);
      // (Where the words were written was at their end. The story begins at its beginning.)
      const scroll = field.current?.closest("[data-scroll]");
      if (scroll) scroll.scrollTop = 0;
      flushSync(() => {
        setEditing(false);
        setVersions("closed");
      });
    };
    // (A field that is not on show yet cannot have the cursor.)
    const come = () => field.current && begin(field.current);
    at?.addEventListener("left", leave);
    at?.addEventListener("came", come);
    return () => {
      at?.removeEventListener("left", leave);
      at?.removeEventListener("came", come);
    };
  }, [id]);
  const fit = () => {
    const at = field.current;
    const scroll = at?.closest("[data-scroll]");
    if (!at || !scroll) return;
    // (For a moment the page is shorter, and may not be able to stay as far down as it is.)
    const was = scroll.scrollTop;
    at.style.height = "auto";
    const words = at.scrollHeight;
    at.style.height = `${Math.max(words + 8, 160)}px`;
    scroll.scrollTop = was;
    // What is written at the end stays in sight, over the keyboard and the key.
    const bar = scroll.nextElementSibling;
    if (!bar || at.selectionEnd < at.value.length) return;
    const under = at.getBoundingClientRect().top + words + 8 - bar.getBoundingClientRect().top;
    if (under > 0) scroll.scrollTop += under;
  };
  useLayoutEffect(() => {
    if (!editing) return;
    fit();
    const at = field.current as HTMLTextAreaElement;
    const scroll = at.closest("[data-scroll]") as Element;
    // The words may be larger in the field than they were: what was at the head of the page is there.
    if (read.current) {
      const { top, through } = read.current;
      scroll.scrollTop = through > 0 ? at.offsetTop + through * at.offsetHeight : top;
      read.current = undefined;
    }
    begin(at);
    // (One that is not on show has no height: it gets it in the frame in which it is first seen.)
    const seen = new ResizeObserver(fit);
    seen.observe(scroll);
    // The keyboard comes a moment later, and takes half of the page.
    const page = window.visualViewport;
    page?.addEventListener("resize", fit);
    return () => {
      seen.disconnect();
      page?.removeEventListener("resize", fit);
    };
  }, [editing]);

  const print = async () => {
    const body = field.current?.value.trim() ?? "";
    if (!body && !entry.sketch) return field.current?.focus();
    // (What is being printed is not printed twice.)
    if (printing.current) return;
    const close = () => flushSync(() => setEditing(false));
    if (body === begun.current.body && !refused) {
      keep(row.id);
      return close();
    }
    // The field stays until the new words are there: the old ones are not seen in between.
    printing.current = true;
    await onCorrect(body, begun.current.revision, close).finally(() => (printing.current = false));
  };
  const parts = entry.body.split(/\s+/).filter(Boolean);
  // (A row of emoji is no word, unless there is nothing else.)
  const words = parts.filter((each) => /[\p{L}\p{N}]/u.test(each)).length || parts.length;
  const facts = [
    [
      "Printed",
      longDate(entry.day) +
        (entry.day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${entry.day.slice(0, 4)}`),
    ],
    ["Sky", skyLine(entry.day, entry.weather)],
    ["Length", words === 1 ? "1 word" : `${number(words)} words`],
  ] as const;

  const why = refused && !editing && (
    <div className="refused" role="group" aria-label="Not sent" data-beside="">
      <p>Your server would not take this: {refused.message}</p>
      <p>It is kept here. Change it and it is sent again, or take a copy.</p>
      <Key
        onClick={() =>
          void navigator.clipboard?.writeText(entry.body).then(
            () => setCopied(true),
            () => undefined,
          )
        }
      >
        {copied ? "Copied" : "Copy"}
      </Key>
    </div>
  );
  // (Under a long one it would not be seen.)
  const isLong = entry.body.length > 600;

  return (
    <Sheet
      name="story"
      label="A story"
      paper={weekday(entry.day)}
      bar={
        editing ? (
          // (A key of its own, and not the other one with new words on it: see `pressedOnce`.)
          <Key main key="print" onClick={() => void print()}>
            Print the correction
          </Key>
        ) : (
          <>
            <Key
              main
              onClick={() => {
                read.current = whereRead();
                begun.current = { body: row.body, revision: row.revision };
                first.current = row.body;
                setEditing(true);
              }}
            >
              Edit
            </Key>
            {!leading && <Key onClick={onLead}>Make it the lead</Key>}
            <Key aria-label="Throw away" onClick={onThrowAway}>
              <Icon name="bin" />
            </Key>
          </>
        )
      }
    >
      <div className="top" data-beside="">
        <TextKey onClick={editing ? leaveIt : onBack}>
          <Icon name="back" />
          {editing ? "Leave it as it was" : back}
        </TextKey>
      </div>
      <div data-beside="">
        <Rule />
      </div>
      {isLong && why}
      {entry.sketch && (
        <div data-beside="">
          <Drawing id={entry.sketch} className="whole-drawing" />
        </div>
      )}
      {editing ? (
        <textarea
          ref={field}
          data-headline
          className={headline ? "correction" : "correction small"}
          style={{ fontSize: size }}
          aria-label="The words"
          defaultValue={first.current}
          onChange={(event) => {
            fit();
            keep(row.id, { body: event.target.value, revision: begun.current.revision });
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void print();
          }}
        />
      ) : (
        <>
          <h2
            className={headline ? "headline whole" : "story-text whole"}
            data-headline
            style={headline ? { fontSize: size } : undefined}
          >
            {headline || story || "A drawing"}
          </h2>
          {headline && story && (
            <p className="story-text" data-beside="">
              {story}
            </p>
          )}
        </>
      )}
      <p className="byline large" data-beside="">
        {byline(entry)}
      </p>
      {row.revision > 1 && !editing && (
        <p
          className="byline large corrected"
          data-beside=""
          data-corrected
          // (Another line once it says when: words that change in place would move.)
          key={corrected}
        >
          Corrected{corrected}.{" "}
          <button
            type="button"
            className="link"
            aria-expanded={versions === "open"}
            onClick={() => {
              if (versions !== "closed") return settle("story", () => setVersions("closed"));
              void onVersions().then((there) =>
                settle("story", () => setVersions(there ? "open" : "away")),
              );
            }}
          >
            {versions === "open" ? "Hide the first version" : "See the first version"}
          </button>
        </p>
      )}
      {row.edit_conflict && !editing && (
        <p className="byline large" data-beside="">
          Edited on two devices. Both versions are kept.
        </p>
      )}
      {versions === "away" && (
        <p className="say" data-beside="there">
          The first version is on your server. It will be here when there is signal.
        </p>
      )}
      {versions === "open" && (
        <ol className="versions" aria-label="Earlier versions" data-beside="there">
          {revisions.map((revision) => (
            <li key={revision.revision}>
              <p className="story-text">{revision.body}</p>
              <p className="byline">
                Until {when(revision.replaced_at, today, entry.day).replace(/^(at|on) /, "")}
              </p>
            </li>
          ))}
        </ol>
      )}
      {!isLong && why}
      <dl className="facts">
        {facts.map(([name, value]) => (
          <div key={name} data-beside="fact">
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
});
