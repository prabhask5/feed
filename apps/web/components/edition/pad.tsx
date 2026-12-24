"use client";

// The passcode, in squares like the crossword's (spec 23). The lock of the app and the sign-in
// screen are this one sheet: only who checks the passcode is different.
import {
  type FormEvent,
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { shake, turnAway, wait } from "@feed/press";
import { longDate, weekday } from "@feed/shared/edition/words";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "spare", "0", "Delete"];
/** The last square is seen full for a moment, however soon there is an answer. */
const FULL_MS = 190;
/** What is said when nothing else is. */
export const YOUR_PASSCODE = "Your passcode";

export interface PadHands {
  /** Wrong: the squares shake, and are empty again. Resolves when they begin to. */
  wrong: () => Promise<void>;
  /** Right: they turn away. Gives where they were, for the page that opens out of them. */
  right: () => Promise<Element>;
}

export function Pad({
  today,
  shape,
  said,
  resting,
  closed,
  onDone,
  spare,
  hands,
  start,
}: {
  today?: string;
  /** Six digits, or a phrase. */
  shape: { kind: "digits" | "phrase"; length: number | null };
  said: string;
  /** While a passcode is being checked. */
  resting?: boolean;
  /** For as long as none is taken: the keys show it. */
  closed?: boolean;
  onDone: (passcode: string) => void;
  /** A key for the empty place beside the zero. */
  spare?: { name: string; label: string; press: () => void };
  hands: Ref<PadHands>;
  /** It is what the stage opens on. */
  start?: boolean;
}) {
  const [typed, setTyped] = useState("");
  // What is typed is also kept where the next key can read it at once: two can arrive faster
  // than the pad is drawn again.
  const digits = useRef("");
  const slots = useRef<HTMLDivElement>(null);
  const phrase = useRef<HTMLInputElement>(null);
  const length = shape.length ?? 6;
  const filled = useRef(0);
  const shaking = useRef(false);
  const full = () => wait(Math.max(0, filled.current + FULL_MS - performance.now()));
  const set = (next: string) => {
    digits.current = next;
    setTyped(next);
  };
  useImperativeHandle(hands, () => ({
    wrong: async () => {
      await full();
      const box = slots.current;
      if (!box) return;
      shaking.current = true;
      void shake(box, "firm").then(() => {
        if (shaking.current) set("");
        shaking.current = false;
      });
      if (phrase.current) {
        phrase.current.value = "";
        phrase.current.focus();
      }
    },
    right: async () => {
      await full();
      const box = slots.current as HTMLDivElement;
      await turnAway([...box.children]);
      return box;
    },
  }));

  const press = (key: string) => {
    if (resting || closed) return;
    // Whoever types on while the squares still shake begins again.
    const before = shaking.current ? "" : digits.current;
    shaking.current = false;
    const next =
      key === "Delete" ? before.slice(0, -1) : before.length < length ? before + key : before;
    if (next === before) return;
    set(next);
    if (next.length !== length) return;
    filled.current = performance.now();
    onDone(next);
  };
  const latest = useRef(press);
  useLayoutEffect(() => {
    latest.current = press;
  });
  // A keyboard types the digits too, from the moment the pad is in the page.
  const digital = shape.kind === "digits";
  useLayoutEffect(() => {
    if (!digital) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^\d$/.test(event.key)) latest.current(event.key);
      else if (event.key === "Backspace") latest.current("Delete");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [digital]);

  const message: ReactNode = (
    // A new line for each thing said: words that change in place would move.
    <p key={said} className="lock-said" role={said === YOUR_PASSCODE ? undefined : "alert"}>
      {said}
    </p>
  );
  return (
    <section
      className={`view lock-sheet paper-${today ? weekday(today) : 3}`}
      data-view="lock"
      data-alone
      aria-label="Locked"
      tabIndex={-1}
      hidden={!start}
    >
      <h1 className="name">Feed</h1>
      <p className="lock-day">{today && longDate(today)}</p>
      {digital ? (
        <>
          <div
            className="slots"
            ref={slots}
            role="status"
            aria-label={`${typed.length} of ${length} digits`}
            style={
              length > 8
                ? ({ "--slot": `${Math.floor(330 / length)}px` } as React.CSSProperties)
                : undefined
            }
          >
            {Array.from({ length }, (_, i) => (
              <i key={i} data-filled={i < typed.length || undefined} />
            ))}
          </div>
          {message}
          <div className="keys" data-resting={closed || undefined}>
            {KEYS.map((key) =>
              key === "spare" ? (
                spare ? (
                  <button
                    key={key}
                    type="button"
                    className="word"
                    aria-label={spare.label}
                    onClick={spare.press}
                  >
                    {spare.name}
                  </button>
                ) : (
                  <span key={key} />
                )
              ) : (
                <button
                  key={key}
                  type="button"
                  className={key === "Delete" ? "word" : undefined}
                  aria-disabled={closed || undefined}
                  onClick={() => press(key)}
                >
                  {key}
                </button>
              ),
            )}
          </div>
        </>
      ) : (
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            if (!resting && !closed && phrase.current?.value) onDone(phrase.current.value);
          }}
        >
          <div className="slots phrase" ref={slots}>
            <input
              ref={phrase}
              type="password"
              aria-label={YOUR_PASSCODE}
              autoComplete="current-password"
              autoFocus
              required
            />
          </div>
          {message}
          <button type="submit" className="key main" aria-disabled={closed || undefined}>
            Open
          </button>
          {spare && (
            <button
              type="button"
              className="text-key"
              aria-label={spare.label}
              onClick={spare.press}
            >
              {spare.name}
            </button>
          )}
        </form>
      )}
    </section>
  );
}

/** How long to wait, in the fewest words. */
export function waitWords(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds >= 3000) return "an hour";
  if (seconds >= 120) return `${Math.ceil(seconds / 60)} minutes`;
  return seconds === 1 ? "a second" : `${seconds} seconds`;
}
