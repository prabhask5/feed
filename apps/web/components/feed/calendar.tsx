"use client";

// Jump to a date: a small desk calendar. A day with thoughts has a graphite dot, heavier the
// more was written; choosing a day goes there, or to the nearest day that has thoughts.
import { useEffect, useMemo, useRef, useState } from "react";
import { dateOfDay, dayNumber } from "@feed/shared/time";
import { Doodle } from "@/components/paper/ink";
import { DAY, type Rows } from "@/lib/feed/rows";
import { dayTitle, MONTHS } from "@/lib/demo/words";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

export function Calendar({ rows, onChoose }: { rows: Rows; onChoose: (day: number) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const counts = useMemo(() => {
    const byDay = new Map<number, number>();
    let first = Infinity;
    let last = -Infinity;
    rows.kinds.forEach((kind, i) => {
      if (kind !== DAY) return;
      const day = rows.values[i] as number;
      byDay.set(day, rows.counts[i] as number);
      first = Math.min(first, day);
      last = Math.max(last, day);
    });
    return { byDay, first, last };
  }, [rows]);
  const [month, setMonth] = useState(() => dateOfDay(counts.last).slice(0, 7));
  useEffect(() => setMonth(dateOfDay(counts.last).slice(0, 7)), [counts.last]);

  const [year, m] = month.split("-").map(Number) as [number, number];
  const firstDay = dayNumber(`${month}-01`);
  const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const offset = (new Date(Date.UTC(year, m - 1, 1)).getUTCDay() + 6) % 7;
  const move = (months: number) => {
    const next = new Date(Date.UTC(year, m - 1 + months, 1)).toISOString().slice(0, 7);
    if (next >= dateOfDay(counts.first).slice(0, 7) && next <= dateOfDay(counts.last).slice(0, 7))
      setMonth(next);
  };

  return (
    <>
      <button
        type="button"
        className="calendar-open"
        aria-label="Jump to a date"
        onClick={() => dialog.current?.showModal()}
      >
        <Doodle name="calendar" seed={8} tool="ink" size={28} />
      </button>
      <dialog ref={dialog} className="sheet stock stock-plain calendar" aria-label="Jump to a date">
        <header>
          <button type="button" aria-label="A year earlier" onClick={() => move(-12)}>
            «
          </button>
          <button type="button" aria-label="A month earlier" onClick={() => move(-1)}>
            ‹
          </button>
          <h2 aria-live="polite">
            {MONTHS[m - 1]} {year}
          </h2>
          <button type="button" aria-label="A month later" onClick={() => move(1)}>
            ›
          </button>
          <button type="button" aria-label="A year later" onClick={() => move(12)}>
            »
          </button>
        </header>
        <div className="calendar-grid">
          {WEEKDAYS.map((name, i) => (
            <span key={i} className="calendar-weekday" aria-hidden="true">
              {name}
            </span>
          ))}
          {Array.from({ length: offset }, (_, i) => (
            <span key={`pad-${i}`} />
          ))}
          {Array.from({ length: days }, (_, d) => {
            const day = firstDay + d;
            const n = counts.byDay.get(day) ?? 0;
            const within = day >= counts.first && day <= counts.last;
            return (
              <button
                key={d}
                type="button"
                disabled={!within}
                aria-label={`${dayTitle(dateOfDay(day))}${n ? `, ${n} thoughts` : ", nothing written"}`}
                onClick={() => {
                  dialog.current?.close();
                  onChoose(day);
                }}
              >
                {d + 1}
                {n > 0 && (
                  <span
                    className="calendar-dot"
                    style={{
                      opacity: Math.min(1, 0.3 + n / 8),
                      scale: String(Math.min(1.6, 0.7 + n / 10)),
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
        <form method="dialog">
          <button className="chip">close</button>
        </form>
      </dialog>
    </>
  );
}
