"use client";

// The first time on a device (spec 23): the back issues come off a rotary press, the newest first,
// with the real count of them. Writing is open all the while.
import { useEffect, useRef, useState } from "react";
import { move, type Rotary, rotary } from "@feed/press";
import { MONTHS, weekday } from "@feed/shared/edition/words";
import { journal } from "@/lib/client/journal";
import { howMany } from "@/lib/edition/total";
import { Icon, Key, Rule } from "./parts";

export function First({
  today,
  onWrite,
  onDone,
}: {
  today: string;
  onWrite: () => void;
  /** Everything is here. Gives the paper that lies on top of the pile, and how many thoughts came. */
  onDone: (from: Element, count: number) => void;
}) {
  const room = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLElement>(null);
  const [come, setCome] = useState({ count: 0, month: "" });
  const [total, setTotal] = useState<number>();
  const press = useRef<Rotary>(undefined);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    // The sheet is measured once it is on show.
    let machine: Rotary | undefined;
    const looks = requestAnimationFrame(() => {
      machine = press.current = rotary(room.current as HTMLDivElement);
    });
    let wanted = true;
    let stop: (() => void) | undefined;
    void howMany().then((all) => wanted && setTotal(all));
    void journal().then((store) => {
      if (!wanted) return;
      const read = async () => {
        const [count, first, status] = await Promise.all([
          store.count(),
          store.firstDate(),
          store.status(),
        ]);
        if (!wanted) return;
        setCome({
          count,
          month: first
            ? (MONTHS[Number(first.slice(5, 7)) - 1] as string) + ` ${first.slice(0, 4)}`
            : "",
        });
        if (!status.unpacking) {
          wanted = false;
          machine?.printed(1);
          done.current(machine?.top() ?? (room.current as Element), count);
        }
      };
      stop = store.onChange(() => void read());
      void read();
    });
    return () => {
      wanted = false;
      stop?.();
      cancelAnimationFrame(looks);
      machine?.stop();
    };
  }, []);

  const share = total ? Math.min(1, come.count / total) : 0;
  const was = useRef(0);
  useEffect(() => {
    press.current?.printed(share);
    if (meter.current)
      void move(
        meter.current,
        [{ transform: `scaleX(${was.current})` }, { transform: `scaleX(${share})` }],
        250,
        "steady",
      );
    was.current = share;
  }, [share]);

  return (
    <section
      className={`view first-sheet paper-${weekday(today)}`}
      data-view="first"
      data-alone
      aria-label="Bringing your papers in"
      tabIndex={-1}
      hidden
    >
      <div className="top">
        <h2>Bringing your papers in</h2>
      </div>
      <Rule />
      <div className="room" ref={room} aria-hidden="true" />
      <p className="how-many" role="status">
        <span key={come.count + (total ?? 0)}>
          {come.count.toLocaleString("en")}
          {total !== undefined && ` of ${Math.max(total, come.count).toLocaleString("en")}`}
        </span>
      </p>
      <div className="meter">
        <i ref={meter} style={{ transform: `scaleX(${share})` }} />
      </div>
      <p className="note" key={come.month}>
        {come.month && `Printing ${come.month}`}
      </p>
      <p className="say">You can write already. The rest comes in behind you.</p>
      <Key main onClick={onWrite}>
        <Icon name="pen" />
        Write
      </Key>
    </section>
  );
}
