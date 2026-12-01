"use client";

// The time ruler on the right edge: a pencil scale with a tick for each year, longer where
// more was written. Dragging it moves through time; a label names the month under the thumb.
import { useEffect, useMemo, useRef, useState } from "react";
import { dateOfDay } from "@feed/shared/time";
import { DAY, rowAt, THOUGHT, YEAR, type Rows } from "@/lib/feed/rows";
import { MONTHS } from "@/lib/demo/words";

interface Props {
  rows: Rows;
  offsets: Float64Array;
  position: () => number;
  jumpTo: (index: number) => void;
  /** Opens a year's title page: a long press on its tick, or Page Up and Page Down. */
  openYear: (index: number) => void;
}

export function Scrubber({ rows, offsets, position, jumpTo, openYear }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [active, setActive] = useState(false);
  const [dragging, setDragging] = useState(false);
  const total = offsets[offsets.length - 1] ?? 1;

  // One tick per year: where its newest day is, and how much the year holds.
  const years = useMemo(() => {
    const found: { year: number; row: number; thoughts: number; title: number }[] = [];
    for (let i = 0; i < rows.kinds.length; i++) {
      if (rows.kinds[i] === DAY) {
        const year = Number(dateOfDay(rows.values[i] as number).slice(0, 4));
        const last = found.at(-1);
        if (last?.year === year) last.thoughts += rows.counts[i] as number;
        else found.push({ year, row: i, thoughts: rows.counts[i] as number, title: i });
      } else if (rows.kinds[i] === YEAR) {
        const mine = found.find((y) => y.year === rows.values[i]);
        if (mine) mine.title = i;
      }
    }
    return found;
  }, [rows]);
  const busiest = Math.max(1, ...years.map((y) => y.thoughts));

  // The scroll listener outlives changes of the feed's height, which are many while it is
  // being measured, so it reads the height through a ref.
  const height = useRef(total);
  useEffect(() => {
    height.current = total;
    setAt(Math.max(0, Math.min(1, position() / total)));
  }, [position, total]);
  useEffect(() => {
    let frame = 0;
    let idle = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setAt(Math.max(0, Math.min(1, position() / height.current))),
      );
      setActive(true);
      clearTimeout(idle);
      idle = window.setTimeout(() => setActive(false), 1400);
    };
    addEventListener("scroll", onScroll, { passive: true });
    return () => {
      removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
      clearTimeout(idle);
    };
  }, [position]);

  const row = rowAt(offsets, at * total);
  // The day the row belongs to. A year's title page belongs to the year above it, a month's
  // rule and a quiet gap to the day below.
  const ofDay = (i: number) => rows.kinds[i] === DAY || rows.kinds[i] === THOUGHT;
  const step = rows.kinds[row] === YEAR ? -1 : 1;
  let dayRow = row;
  while (dayRow > 0 && dayRow < rows.kinds.length - 1 && !ofDay(dayRow)) dayRow += step;
  const date = dateOfDay(rows.values[dayRow] ?? 0);
  const label = `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

  const fraction = (clientY: number) => {
    const box = track.current?.getBoundingClientRect();
    return box ? Math.max(0, Math.min(1, (clientY - box.top) / box.height)) : 0;
  };
  const go = (f: number) => jumpTo(rowAt(offsets, f * total));
  // Whether a drag is under way is read by handlers within one frame of its start, so it is a ref as well.
  const press = useRef({ timer: 0, y: 0, down: false });

  const stepYear = (direction: 1 | -1) => {
    const current = years.findIndex((y) => y.year === Number(date.slice(0, 4)));
    const next = years[Math.max(0, Math.min(years.length - 1, current + direction))];
    if (next) openYear(direction === 1 ? next.title : next.row);
  };

  return (
    <div
      ref={track}
      className={`scrubber${active || dragging ? " active" : ""}`}
      role="slider"
      tabIndex={0}
      aria-label="Move through time"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(at * 100)}
      aria-valuetext={label}
      onPointerDown={(event) => {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // A pointer that cannot be captured still drags while it stays over the ruler.
        }
        setDragging(true);
        press.current.down = true;
        const f = fraction(event.clientY);
        go(f);
        press.current.y = event.clientY;
        // Held still on a year's tick: its title page opens.
        press.current.timer = window.setTimeout(() => {
          const near = years.find((y) => Math.abs((offsets[y.row] ?? 0) / total - f) < 0.012);
          if (near) openYear(near.title);
        }, 550);
      }}
      onPointerMove={(event) => {
        if (!press.current.down) return;
        if (Math.abs(event.clientY - press.current.y) > 6) clearTimeout(press.current.timer);
        go(fraction(event.clientY));
      }}
      onPointerUp={() => {
        clearTimeout(press.current.timer);
        press.current.down = false;
        setDragging(false);
      }}
      onPointerCancel={() => {
        clearTimeout(press.current.timer);
        press.current.down = false;
        setDragging(false);
      }}
      onKeyDown={(event) => {
        const step = { ArrowDown: 0.01, ArrowUp: -0.01, End: 1, Home: -1 }[event.key];
        if (step !== undefined) {
          event.preventDefault();
          go(Math.max(0, Math.min(1, at + step)));
        } else if (event.key === "PageDown" || event.key === "PageUp") {
          event.preventDefault();
          stepYear(event.key === "PageDown" ? 1 : -1);
        }
      }}
    >
      {years.map((y) => (
        <span
          key={y.year}
          className="scrubber-tick"
          style={{
            // Placed by a transform, as everything that moves is: `--at` is its share of the ruler.
            ["--at" as string]: (offsets[y.row] ?? 0) / total,
            width: `${8 + (y.thoughts / busiest) * 14}px`,
          }}
        />
      ))}
      <span className="scrubber-thumb" style={{ ["--at" as string]: at }}>
        {/* A new label for each month, not a changed one: text that changes in place counts as moving. */}
        <span key={label} className="scrubber-label">
          {label}
        </span>
      </span>
    </div>
  );
}
