"use client";

// A list that only the server knows (spec 23). Its lines have their places from the start, pressed
// into the paper; when the answer comes, each is printed over its own shape. A list that was read a
// moment ago is there at once, and is only read again.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { pressLines, printLines } from "@feed/press";
import { kept } from "@/lib/client/demo";
import { onReach } from "@/lib/client/journal";
import { whileLaid } from "@/lib/edition/laid";
import { settle } from "@/lib/edition/settle";

type What = "devices" | "tokens" | "passkeys";
/** What was read since the page was opened. */
const known = new Map<What, unknown[]>();
/** How many there were the last time, for the shape of the list: kept on the device. */
const KEY = "fd-lines";
const counts = (): Partial<Record<What, number>> => {
  try {
    return JSON.parse(kept().getItem(KEY) ?? "{}") as Partial<Record<What, number>>;
  } catch {
    return {};
  }
};
export function remember(what: What, lines: unknown[]): void {
  known.set(what, lines);
  kept().setItem(KEY, JSON.stringify({ ...counts(), [what]: lines.length }));
}
/** Reads what only the server knows, and once more when it can be reached again. `read` gives whether it was. */
export function useServer(read: () => Promise<boolean>): void {
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    let state: "none" | "asked" | "read" = "none";
    const go = async () => {
      if (state !== "none") return;
      state = "asked";
      state = (await latest.current()) ? "read" : "none";
    };
    void go();
    return onReach((reached) => reached && void go());
  }, []);
}
export const recall = <T,>(what: What) => known.get(what) as T[] | undefined;

export function Arriving<T extends { id: string }>({
  what,
  label,
  lines,
  line,
  guess,
}: {
  what: What;
  label: string;
  /** Nothing until they are known. */
  lines: T[] | undefined;
  line: (each: T) => ReactNode;
  /** A line of the usual shape. It is never seen: only where its words stand. */
  guess: (i: number) => ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const blind = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(lines);
  const [many] = useState(() => counts()[what] ?? (what === "devices" ? 1 : 0));
  useLayoutEffect(() => {
    const at = list.current as HTMLUListElement;
    if (shown || many === 0) return;
    blind.current = whileLaid(at, () => pressLines(at));
    at.after(blind.current);
    return () => blind.current?.remove();
    // Once: a list that was not there when the page came.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!lines || lines === shown) return;
    // (Not from inside an effect: it is laid out on the spot.)
    queueMicrotask(() => {
      const at = list.current;
      if (!at) return;
      const change = () => flushSync(() => setShown(lines));
      if (shown) settle("page", () => setShown(lines));
      else void printLines(at, blind.current ?? document.createElement("div"), change);
    });
  }, [lines, shown]);
  return (
    <div className="lines">
      <ul
        className={shown ? "list" : "list pressed"}
        aria-label={label}
        ref={list}
        aria-busy={!shown}
      >
        {shown
          ? shown.map((each) => <li key={each.id}>{line(each)}</li>)
          : Array.from({ length: many }, (_, i) => (
              <li key={i} aria-hidden="true">
                {guess(i)}
              </li>
            ))}
      </ul>
    </div>
  );
}

/** How long ago today, and before that the day. */
export function whenInWords(iso: string, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes === 1 ? "a minute ago" : `${minutes} minutes ago`;
  if (minutes < 24 * 60 && new Date(iso).toDateString() === now.toDateString())
    return minutes < 120 ? "an hour ago" : `${Math.floor(minutes / 60)} hours ago`;
  return dayInWords(iso, now);
}
/** "today", "yesterday", or the day: with its year once that is another. */
export function dayInWords(iso: string, today = new Date()): string {
  const at = new Date(iso);
  if (at.toDateString() === today.toDateString()) return "today";
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (at.toDateString() === yesterday.toDateString()) return "yesterday";
  return at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    ...(at.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}
