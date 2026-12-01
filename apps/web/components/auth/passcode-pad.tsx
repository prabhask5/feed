"use client";

// The passcode pad: a cover with a key, a dot for every digit, and keys drawn by hand. The
// lock of the design, the sign-in screen and the lock of the installed app are this one pad.
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { ellipse, rectangle, scribble } from "@feed/paper";
import { Doodle, Ink, once } from "@/components/paper/ink";
import { count } from "@/lib/demo/words";
import { LOOK } from "@/lib/look";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "←"];

export function PasscodePad({
  length = 6,
  hint = "your passcode",
  busy = false,
  waiting = false,
  attempt = 0,
  onDone,
  spare,
  children,
}: {
  /** How many digits the passcode has. */
  length?: number;
  hint?: string;
  /** While the passcode is being checked the keys rest. */
  busy?: boolean;
  /** Locked out for a while: the keys rest, and look it. */
  waiting?: boolean;
  /** Changes when an attempt has failed: the dots are emptied. */
  attempt?: number;
  /** Called with the digits once all of them are in. */
  onDone?: (passcode: string) => void;
  /** A key for the empty place beside the zero. */
  spare?: ReactNode;
  /** What is said under the dots: why it did not work, how long to wait. */
  children?: ReactNode;
}) {
  const [typed, setTyped] = useState("");
  // What has been typed is also kept where the next key can read it at once: two keys can
  // arrive faster than the pad is drawn again.
  const digits = useRef("");
  const set = (next: string) => {
    digits.current = next;
    setTyped(next);
  };
  // Emptied as the pad is drawn, never a moment later, when a digit may already be in.
  useLayoutEffect(() => set(""), [attempt]);

  const press = (key: string) => {
    if (busy || waiting) return;
    const before = digits.current;
    const next = key === "←" ? before.slice(0, -1) : before.length < length ? before + key : before;
    if (next === before) return;
    set(next);
    if (next.length === length) onDone?.(next);
  };
  // A keyboard types the digits too. It is given the newest `press` as the pad is drawn, not
  // a moment after: a key struck the instant the pad wakes must not meet the pad still resting.
  const latest = useRef(press);
  useLayoutEffect(() => {
    latest.current = press;
  });
  // Listening from the moment the pad is in the page, before it is painted.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^\d$/.test(event.key)) latest.current(event.key);
      else if (event.key === "Backspace") latest.current("←");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const frame = (key: string, i: number) =>
    once(`key|${key}`, () => ellipse(34, 34, 29, 29, { seed: i + 40, tool: LOOK.tool }));
  return (
    <div className="lock">
      <span className="lock-doodle" style={{ color: "var(--pencil-0)" }}>
        <Doodle name="key" seed={9} tool={LOOK.tool} size={72} />
      </span>
      <h1 className="lock-title">Feed</h1>
      <p className="lock-hint">{hint}</p>
      <p
        className="lock-dots"
        role="status"
        aria-label={`${count(typed.length)} of ${count(length)} digits entered`}
      >
        {Array.from({ length }, (_, i) => (
          <Ink key={i} box={[20, 20]} size={18} weight={1.6}>
            <path
              d={once(`dot|${i}`, () => ellipse(10, 10, 7, 7, { seed: i + 3, tool: "pencil" }))}
            />
            {i < typed.length && (
              <path
                className="shade"
                d={once(`dotfill|${i}`, () =>
                  scribble(rectangle(4, 4, 12, 12), { seed: i, gap: 2 }),
                )}
              />
            )}
          </Ink>
        ))}
      </p>
      {children}
      <div className="keypad" data-waiting={waiting || undefined}>
        {KEYS.map((key, i) =>
          key === "" ? (
            <span key={i}>{spare}</span>
          ) : (
            <button
              key={key}
              type="button"
              aria-label={key === "←" ? "Delete" : key}
              disabled={busy || waiting}
              onClick={() => press(key)}
            >
              <Ink box={[68, 68]} size={68} weight={2.6} className="key-frame">
                <path d={frame(key, i)} />
              </Ink>
              <span>{key}</span>
            </button>
          ),
        )}
      </div>
    </div>
  );
}
