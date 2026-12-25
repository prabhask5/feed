"use client";

// Choosing a passcode, on the squares it is then asked for with (spec 05): a new one, and that one
// once more; and before them, where there is one already, the one it is now. The squares turn over
// between them.
import { type FormEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { shake, turnIn, turnOver, typeset, wait } from "@feed/press";
import { FULL_MS, Keys, keysTyped, YOUR_PASSCODE } from "./pad";

export type Ask = "now" | "fresh" | "again";
/** What is not right, and what is asked again because of it. */
export interface Refusal {
  said: string;
  ask: Ask;
}

const LEAST = 6;
const MOST = 12;
const LONGER = "Longer";

export function Choosing({
  first,
  shape = { kind: "digits", length: LEAST },
  words,
  about,
  on,
  onNow,
  onChosen,
}: {
  first: "now" | "fresh";
  /** Of the passcode there is now. */
  shape?: { kind: "digits" | "phrase"; length: number | null };
  /** For each thing asked: its title, and a line under the squares. */
  words: Record<Ask, [title: string, line: string]>;
  /** What stands under the title. */
  about?: ReactNode;
  /** Whether what is typed on a keyboard is meant for these squares. */
  on: boolean;
  /** Says what is wrong with the passcode now, or nothing. */
  onNow?: (now: string) => Promise<string | undefined>;
  onChosen: (chosen: string, now: string) => Promise<Refusal | undefined>;
}) {
  const [ask, setAsk] = useState<Ask>(first);
  const [length, setLength] = useState(first === "now" ? (shape.length ?? LEAST) : LEAST);
  const [typed, setTyped] = useState("");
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
    /** Pressed while the squares were still turning: they have their turn after it. */
    early: [] as string[],
  });

  // These two are set letter by letter, and are nobody else's to change.
  useLayoutEffect(() => {
    [title, line].forEach((part, i) => {
      if (part.current) part.current.textContent = words[first][i] as string;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (next: string) => {
    it.current.typed = next;
    setTyped(next);
  };
  const say = (text: string) => line.current && void typeset(line.current, text);
  /** The squares turn over to the next thing asked. */
  const turnTo = async (next: Ask, said = words[next][1]) => {
    const long =
      next === "now" ? (shape.length ?? LEAST) : next === "fresh" ? LEAST : it.current.length;
    say("");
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
  const answer = async (given: string) => {
    const state = it.current;
    state.busy = true;
    try {
      if (state.ask === "now") {
        const said = await onNow?.(given);
        if (said) return await wrong(said);
        state.now = given;
        return await turnTo("fresh");
      }
      if (state.ask === "fresh") {
        state.fresh = given;
        return await turnTo("again");
      }
      if (given !== state.fresh) {
        await wrong("That was another one. From the start.");
        return await turnTo("fresh");
      }
      const refused = await onChosen(given, state.now);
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
  const phrase = ask === "now" && shape.kind === "phrase";
  useLayoutEffect(
    () => (on && !phrase ? keysTyped((key) => latest.current(key)) : undefined),
    [on, phrase],
  );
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
      {phrase ? (
        <form
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            const field = event.currentTarget.querySelector("input") as HTMLInputElement;
            if (!it.current.busy && field.value)
              void answer(field.value).then(() => (field.value = ""));
          }}
        >
          <div className="slots phrase" ref={box}>
            <input
              type="password"
              aria-label={YOUR_PASSCODE}
              autoComplete="current-password"
              required
            />
          </div>
        </form>
      ) : (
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
      )}
      <p className="lock-said" role="status" ref={line} />
      {!phrase && (
        <Keys
          onKey={press}
          spare={
            <button
              type="button"
              className="word"
              style={ask === "fresh" ? undefined : { visibility: "hidden" }}
              aria-label="Longer: one more digit"
              onClick={() => press(LONGER)}
            >
              {LONGER}
            </button>
          }
        />
      )}
    </div>
  );
}
