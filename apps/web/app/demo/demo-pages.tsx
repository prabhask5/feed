"use client";

import { useEffect, useState } from "react";
import { archive, generateDay } from "@feed/shared/seed";
import { type Thought } from "@feed/shared";
import { dateOfDay, dayNumber } from "@feed/shared/time";

/** How many of the most recent days with thoughts are shown. */
const PAGES = 5;

interface Page {
  date: string;
  thoughts: Thought[];
}

/** The device's calendar date, as YYYY-MM-DD. */
function today(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

const dayTitle = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const clocks = new Map<string, Intl.DateTimeFormat>();
/** The time on the clock where the thought was written, and the place if it has one. */
function stamp(thought: Thought): string {
  let clock = clocks.get(thought.tz);
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: thought.tz,
    });
    clocks.set(thought.tz, clock);
  }
  const time = clock.format(thought.writtenAt);
  return thought.place ? `${time} · ${thought.place}` : time;
}

/** Lets the browser paint and take input before the next piece of work. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve));

/**
 * The newest pages of the demo archive. They exist only in the browser, never in the HTML,
 * and are made one day per task so that the main thread is never held.
 */
export function DemoPages() {
  const [pages, setPages] = useState<Page[]>([]);

  useEffect(() => {
    let wanted = true;
    void (async () => {
      const end = today();
      const spec = archive("demo", end);
      const made: Page[] = [];
      for (let day = dayNumber(end); made.length < PAGES && day > dayNumber(end) - 60; day--) {
        await nextTask();
        if (!wanted) return;
        const date = dateOfDay(day);
        const thoughts = generateDay(spec, date).reverse();
        if (thoughts.length === 0) continue;
        made.push({ date, thoughts });
        setPages([...made]);
      }
    })();
    return () => {
      wanted = false;
    };
  }, []);

  return (
    <div data-testid="demo-pages">
      {pages.map((page) => (
        <section key={page.date} aria-labelledby={`day-${page.date}`}>
          <h2 id={`day-${page.date}`}>{dayTitle.format(new Date(`${page.date}T00:00:00Z`))}</h2>
          <ol className="page">
            {page.thoughts.map((thought) => (
              <li key={thought.id} className="thought">
                <time className="stamp" dateTime={new Date(thought.writtenAt).toISOString()}>
                  {stamp(thought)}
                </time>
                <p>{thought.body}</p>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
