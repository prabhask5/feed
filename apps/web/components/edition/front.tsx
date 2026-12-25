"use client";

// The stories of a day, set so that they fill its page (spec 23). They are set once where nobody sees
// them, to know how high each is; then each goes to its column. Both happen before the page is
// painted.
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { WIDE } from "@feed/press";
import { fill, type Filled, fitted, MOST, type Set } from "@feed/shared/edition/fill";
import { type Entry, IN_FULL } from "@feed/shared/edition/paper";
import { whileLaid } from "@/lib/edition/laid";

/** The room between two columns, and between a story and the next. */
const GUTTER = 28;
const AFTER = { story: 25, line: 17, lineClose: 13 };
/** What a page keeps besides its head, its picture and its stories: the margins and the keys. */
const KEPT = 22 + 136 + 34;
/** The lowest a picture gets, on a usual page and on one that is set closer. */
const LOWEST = { usual: 130, close: 100 };
/** The paper of the day before, in sight under this one. */
const BENEATH = 62;

interface Setting extends Filled {
  /** Three on a computer, two on a narrow one and on a phone, or one. */
  count: number;
  wide: boolean;
  /** Lower head, lower picture, smaller headline: the page is full. */
  close: boolean;
}

export const CLOSE_HEADLINE = (size: number) => Math.max(23, size * 0.8);

/** Sets a page that has the lead on it, and every story once whole and once as a line. */
function setPage(news: HTMLElement, stories: number, beneath: boolean): Setting {
  const sheet = news.closest<HTMLElement>(".view") as HTMLElement;
  const wide = (news.closest(".stage") as HTMLElement).clientWidth >= WIDE;
  const probe = news.querySelector(".probe") as HTMLElement;
  const lead = news.querySelector(".lead") as HTMLElement;
  const headline = lead.querySelector<HTMLElement>(".headline");
  const count = wide ? (news.clientWidth > 700 ? 3 : 2) : Math.min(2, stories);
  const over = count > 2;
  probe.style.width = `${(news.clientWidth - (count - 1) * GUTTER) / count}px`;

  let close = false;
  const heights = () => {
    const all = [...probe.children].map((each) => (each as HTMLElement).offsetHeight);
    const whole = all.length - stories;
    return {
      // (The oldest of a very long day are only ever a line, and only measured as one.)
      story: all.slice(0, whole).map((high) => high + AFTER.story),
      line: all.slice(whole).map((high) => high + (close ? AFTER.lineClose : AFTER.line)),
      lead: over ? lead.offsetHeight + AFTER.story : 0,
    };
  };
  if (!wide) return { ...fill(count, heights(), IN_FULL), count, wide, close };

  const high = (part: string) => sheet.querySelector<HTMLElement>(part)?.offsetHeight ?? 0;
  const room = () =>
    (sheet.querySelector("[data-scroll]") as HTMLElement).clientHeight -
    high(".ears") -
    high(".dateline") -
    KEPT -
    (close ? LOWEST.close : LOWEST.usual) -
    (over ? 0 : lead.offsetHeight + AFTER.story);
  // First with the day before still in sight under it, then without; then set closer.
  let set = fitted(count, heights(), room() - (beneath ? BENEATH : 0));
  set ??= fitted(count, heights(), room());
  if (!set) {
    close = true;
    sheet.dataset.close = "";
    const size = headline?.style.fontSize ?? "";
    if (headline) headline.style.fontSize = `${CLOSE_HEADLINE(parseFloat(size))}px`;
    const now = heights();
    set = fitted(count, now, room()) ?? fill(count, now, 0);
    if (headline) headline.style.fontSize = size;
  }
  return { ...set, count, wide, close };
}

export function Front({
  lead,
  stories,
  beneath,
  story,
  line,
}: {
  lead: (close: boolean) => ReactNode;
  stories: readonly Entry[];
  /** The day before is under this one. */
  beneath: boolean;
  story: (entry: Entry) => ReactNode;
  line: (entry: Entry) => ReactNode;
}) {
  const news = useRef<HTMLDivElement>(null);
  const [set, setSet] = useState<Setting & { of: string; width: number; height: number }>();
  // What it was set for: the same words in the same places are not set again.
  const of = JSON.stringify([
    beneath,
    stories.map(({ id, body, place, sketch }) => [id, body, place, sketch]),
  ]);
  const ready = set?.of === of ? set : undefined;

  const size = (at: HTMLElement) => ({
    width: at.clientWidth,
    height: at.closest("[data-scroll]")?.clientHeight ?? 0,
  });
  useLayoutEffect(() => {
    const at = news.current as HTMLDivElement;
    const sheet = at.closest<HTMLElement>(".view") as HTMLElement;
    if (!ready) {
      delete sheet.dataset.close;
      if (stories.length === 0) return;
      setSet(whileLaid(at, () => ({ ...setPage(at, stories.length, beneath), of, ...size(at) })));
    } else sheet.toggleAttribute("data-close", ready.close);
  }, [ready, stories.length, beneath, of]);
  // A page of another size is set anew, before anybody sees it.
  const latest = useRef(ready);
  latest.current = ready;
  useEffect(() => {
    const at = news.current as HTMLDivElement;
    const watch = new ResizeObserver(() => {
      const now = size(at);
      const was = latest.current;
      if (!was || now.width === 0) return;
      if (now.width !== was.width || (was.wide && now.height !== was.height))
        flushSync(() => setSet(undefined));
    });
    watch.observe(at);
    watch.observe(at.closest("[data-scroll]") as Element);
    return () => watch.disconnect();
  }, []);

  if (stories.length === 0)
    return (
      <div className="news" ref={news}>
        {lead(false)}
      </div>
    );
  if (!ready)
    return (
      <div className="news set" ref={news}>
        {lead(false)}
        {/* (Its own element, which never becomes the columns: it is given a width by hand.) */}
        <div className="probe" key="probe" aria-hidden="true">
          {stories.slice(0, MOST).map((entry) => (
            <Fragment key={entry.id}>{story(entry)}</Fragment>
          ))}
          {stories.map((entry) => (
            <Fragment key={entry.id}>{line(entry)}</Fragment>
          ))}
        </div>
      </div>
    );

  const column = (of: Set[], i: number) => (
    <div className="column" key={i}>
      {of.map(({ at, whole }, n) => {
        const entry = stories[at] as Entry;
        return (
          <Fragment key={entry.id}>
            {n > 0 && <hr className={!whole && !of[n - 1]?.whole ? "near" : undefined} />}
            {(whole ? story : line)(entry)}
          </Fragment>
        );
      })}
    </div>
  );
  const { columns, count, wide, close } = ready;
  if (count > 2)
    return (
      <div className="news set three" ref={news}>
        <div>
          {lead(close)}
          {columns[0]?.length ? (
            <div className="pair">
              {columns
                .slice(0, 2)
                .filter((of) => of.length)
                .map(column)}
            </div>
          ) : null}
        </div>
        {column(columns[2] ?? [], 2)}
      </div>
    );
  if (wide)
    return (
      <div className="news set" ref={news}>
        {lead(close)}
        <div className="pair">{columns.map(column)}</div>
      </div>
    );
  return (
    <div className="news set" ref={news}>
      {lead(close)}
      <div className="pair">
        {columns.map((of, i) =>
          column(
            of.filter(({ whole }) => whole),
            i,
          ),
        )}
      </div>
      {stories.length > IN_FULL && (
        <>
          <h3 className="in-brief" data-moves="brief">
            In brief
          </h3>
          {stories.slice(IN_FULL).map((entry) => (
            <Fragment key={entry.id}>{line(entry)}</Fragment>
          ))}
        </>
      )}
    </div>
  );
}
