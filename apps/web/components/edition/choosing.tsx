"use client";

// Choosing a passcode, on the squares it is then asked for with (spec 05): a new one, and that one
// once more; and before them, where there is one already, the one it is now. The squares turn over
// between them.
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { shake, turnIn, turnOver, typeset, wait } from "@feed/press";
import { waits } from "@/lib/edition/waits";
import { FULL_MS, Keys, keysTyped, waitWords } from "./pad";

export type Ask = "now" | "fresh" | "again";
/** What is not right, and what is asked again because of it. */
export interface Refusal {
  said: string;
  ask: Ask;
}
/** The one there is now was wrong; or there were too many of those, and none is taken until then. */
export type NotNow = { said: string } | { until: number };

const LEAST = 6;
const MOST = 12;
const LONGER = "Longer";

export function Choosing({
  first,
  now = LEAST,
  words,
  about,
  on,
  onNow,
  onChosen,
}: {
  first: "now" | "fresh";
  /** How many digits the passcode there is now has. */
  now?: number;
  /** For each thing asked: its title, and a line under the squares. */
  words: Record<Ask, [title: string, line: string]>;
  /** What stands under the title. */
  about?: ReactNode;
  /** Whether what is typed on a keyboard is meant for these squares. */
  on: boolean;
  /** Says what is wrong with the passcode now, or nothing. */
  onNow?: (now: string) => Promise<NotNow | undefined>;
  onChosen: (chosen: string, now: string) => Promise<Refusal | undefined>;
}) {
  const [ask, setAsk] = useState<Ask>(first);
  const [length, setLength] = useState(first === "now" ? now : LEAST);
  const [typed, setTyped] = useState("");
  const [isClosed, setIsClosed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  /** What the next key has to know at once: two can come before the squares are drawn again. */
  const it = useRef({
    typed: "",
    now: "",
    fresh: "",
    length,
    ask,
    busy: false,
    /** What the line says. */
    line: "",
    /** Pressed while the squares were still turning: they have their turn after it. */
    early: [] as string[],
  });

  // These two are set letter by letter, and are nobody else's to change.
  useLayoutEffect(() => {
    [title, line].forEach((part, i) => {
      if (part.current) part.current.textContent = words[first][i] as string;
    });
    it.current.line = words[first][1];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (next: string) => {
    it.current.typed = next;
    setTyped(next);
  };
  const say = (text: string) => {
    if (it.current.line === text) return;
    it.current.line = text;
    if (line.current) void typeset(line.current, text);
  };
  /** The squares turn over to the next thing asked. */
  const turnTo = async (next: Ask, said = words[next][1]) => {
    const long = next === "now" ? now : next === "fresh" ? LEAST : it.current.length;
    // (What was wrong stays under what is asked next.)
    if (said !== it.current.line) say("");
    await turnOver(
      () => [...(box.current?.children ?? [])] as HTMLElement[],
      () => {
        Object.assign(it.current, { ask: next, length: long, typed: "" });
        flushSync(() => {
          setAsk(next);
          setLength(long);
          setTyped("");
        });
        if (title.current) void typeset(title.current, words[next][0]);
        say(said);
      },
    );
  };
  const wrong = async (text: string) => {
    say(text);
    it.current.early = [];
    if (box.current) await shake(box.current, "firm");
    set("");
  };
  /** Too many wrong ones: it says how long, and counts down. */
  const closed = async (until: number) => {
    const left = () => waitWords(until - Date.now());
    setIsClosed(true);
    await wrong(`Too many tries. Again in ${left()}.`);
    while (line.current && until > Date.now()) {
      line.current.textContent = `Too many tries. Again in ${left()}.`;
      await wait((until - Date.now()) % 1000 || 1000);
    }
    setIsClosed(false);
    say("");
  };
  const asks = <T,>(work: () => Promise<T>) => waits(box.current as Element, work);
  const answer = async (given: string) => {
    const state = it.current;
    state.busy = true;
    try {
      if (state.ask === "now") {
        const not = await asks(async () => onNow?.(given));
        if (not && "until" in not) return await closed(not.until);
        if (not) return await wrong(not.said);
        state.now = given;
        return await turnTo("fresh");
      }
      if (state.ask === "fresh") {
        state.fresh = given;
        return await turnTo("again");
      }
      if (given !== state.fresh) {
        const another = "That was another one. From the start.";
        await wrong(another);
        return await turnTo("fresh", another);
      }
      const refused = await asks(() => onChosen(given, state.now));
      if (!refused) return;
      await wrong(refused.said);
      await turnTo(refused.ask, refused.said);
    } finally {
      state.busy = false;
      while (state.early.length > 0 && !state.busy) latest.current(state.early.shift() as string);
    }
  };
  const press = (key: string) => {
    const state = it.current;
    if (state.busy) return void state.early.push(key);
    if (key === LONGER) return longer();
    const next = key === "Delete" ? state.typed.slice(0, -1) : state.typed + key;
    set(next);
    if (next.length < state.length) return;
    state.busy = true;
    // The last square is seen full for a moment.
    void wait(FULL_MS).then(() => answer(next));
  };
  const latest = useRef(press);
  useLayoutEffect(() => {
    latest.current = press;
  });
  useLayoutEffect(() => (on ? keysTyped((key) => latest.current(key)) : undefined), [on]);
  const longer = () => {
    const state = it.current;
    if (state.ask !== "fresh" || state.length >= MOST) return;
    state.length++;
    flushSync(() => setLength(state.length));
    if (box.current?.lastElementChild) void turnIn(box.current.lastElementChild);
  };

  return (
    <div className="choosing">
      <h2 className="title" ref={title} />
      {about}
      <div
        className="slots"
        ref={box}
        role="status"
        aria-label={`${typed.length} of ${length} digits`}
        data-many={length > 10 ? "most" : length > 8 ? "more" : undefined}
      >
        {Array.from({ length }, (_, i) => (
          // Another thing asked has squares of its own: the last ones have turned away.
          <i key={ask + i} data-filled={i < typed.length || undefined} />
        ))}
      </div>
      <p className="lock-said" role="status" ref={line} />
      <Keys
        onKey={press}
        closed={isClosed}
        spare={
          <button
            type="button"
            className="word"
            style={ask === "fresh" && length < MOST ? undefined : { visibility: "hidden" }}
            aria-label="Longer: one more digit"
            onClick={() => press(LONGER)}
          >
            {LONGER}
          </button>
        }
      />
    </div>
  );
}
