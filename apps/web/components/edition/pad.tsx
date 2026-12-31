"use client";

// The passcode, in squares like the crossword's (spec 05, 23). The lock of the app and the sign-in are
// this one sheet, and it has no words: a picture, the squares, the keys, and a passkey for whoever has
// one. Only who checks what is typed is different.
import {
  Fragment,
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { shake, turnAway, wait } from "@feed/press";
import { weekday } from "@feed/shared/edition/words";
import { canHavePasskeys } from "@/lib/client/passkey";
import { Key } from "./parts";
import { Sign } from "./signs";
import { Stand } from "./stand";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "spare", "0", "Delete"];
/** The last square is seen full for a moment, however soon there is an answer. */
export const FULL_MS = 190;
/** The shutter is well on its way up before the squares turn. */
const UP_MS = 420;
/** What the squares are, for whoever cannot see them. */
const YOUR_PASSCODE = "Your passcode";
export const NOT_THAT = "Not that one.";

export interface PadHands {
  /** Wrong: the squares shake, and are empty again. Resolves when they begin to. */
  wrong: () => Promise<void>;
  /** Right: the stand opens and they turn away. Gives where they were, for the page that opens out of them. */
  right: () => Promise<Element>;
}

export function Pad({
  today,
  shape,
  said,
  until,
  onWaited,
  resting,
  closed,
  onDone,
  onPasskey,
  hands,
  start,
}: {
  today?: string;
  /** Six digits or more; or a phrase, from before passcodes were digits only. */
  shape: { kind: "digits" | "phrase"; length: number | null };
  /** What went wrong. There are no other words. */
  said: string;
  /** None is taken until then, in epoch milliseconds: it is counted down. */
  until?: number;
  onWaited?: () => void;
  /** While a passcode is being checked. */
  resting?: boolean;
  /** For as long as none is taken: the keys show it. */
  closed?: boolean;
  onDone: (passcode: string) => void;
  /** There is a passkey for this address. */
  onPasskey?: () => void;
  hands: Ref<PadHands>;
  /** It is what the stage opens on. */
  start?: boolean;
}) {
  const [typed, setTyped] = useState("");
  const [isRight, setIsRight] = useState(false);
  // What is typed is also kept where the next key can read it at once: two can arrive faster
  // than the pad is drawn again.
  const digits = useRef("");
  const slots = useRef<HTMLDivElement>(null);
  const phrase = useRef<HTMLInputElement>(null);
  const length = shape.length ?? 6;
  const filled = useRef(0);
  const shaking = useRef(false);
  /** Typed while a passcode was being checked, or before the page knew what it asks for. */
  const early = useRef<string[]>([]);
  const left = useCountdown(until, onWaited);
  const isClosed = closed || left > 0;
  /** It takes none just now, and will in a moment: what is typed meanwhile is not lost. */
  const isBusy = resting || closed;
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
      setIsRight(true);
      await wait(UP_MS);
      const box = slots.current as HTMLDivElement;
      await turnAway([...box.children]);
      return box;
    },
  }));

  const press = (key: string) => {
    if (left > 0) return;
    if (isBusy) return void early.current.push(key);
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
  useLayoutEffect(() => {
    if (!isBusy) for (const key of early.current.splice(0)) latest.current(key);
  }, [isBusy]);
  // A keyboard types the digits too, from the moment the pad is in the page.
  const digital = shape.kind === "digits";
  useLayoutEffect(() => {
    if (digital) return keysTyped((key) => latest.current(key));
    return undefined;
  }, [digital]);

  const words = left > 0 ? `Too many tries. Again in ${waitWords(left * 1000)}.` : said;
  const passkey = onPasskey && canHavePasskeys() && (
    <Key className="key use-passkey" disabled={resting} onClick={onPasskey}>
      <Sign name="passkey" />
      Use a passkey
    </Key>
  );
  return (
    <section
      className={`view lock-sheet paper-${today ? weekday(today) : 0}`}
      data-view="lock"
      data-alone
      aria-label="Locked"
      tabIndex={-1}
      hidden={!start}
    >
      <Stand typed={digital ? typed.length / length : 0} isOpen={isRight} />
      <div className="pin">
        {digital ? (
          <div
            className="slots"
            ref={slots}
            // (Its answer, or, on the page to sign in on, the server's first word.)
            data-waits={isBusy ? "" : undefined}
            role="status"
            aria-label={`${typed.length} of ${length} digits`}
            data-many={length > 10 ? "most" : length > 8 ? "more" : undefined}
          >
            {Array.from({ length }, (_, i) => (
              <i key={i} data-filled={i < typed.length || undefined} />
            ))}
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!resting && !isClosed && phrase.current?.value) onDone(phrase.current.value);
            }}
          >
            <div className="slots phrase" ref={slots} data-waits={isBusy ? "" : undefined}>
              <input
                ref={phrase}
                type="password"
                aria-label={YOUR_PASSCODE}
                autoComplete="current-password"
                enterKeyHint="go"
                autoFocus
                required
              />
            </div>
          </form>
        )}
        {/* A new line for each thing said: words that change in place would move. (The seconds are
            not read out one by one.) */}
        <p
          key={words}
          className="lock-said"
          role={words && left === 0 ? "alert" : undefined}
          aria-hidden={left > 0 || undefined}
        >
          {words}
        </p>
        {left > 0 && <Once>{words}</Once>}
        {digital && <Keys onKey={press} closed={isClosed} />}
        {passkey}
      </div>
    </section>
  );
}

/** Read out as it was when it came, and not again for each second. */
function Once({ children }: { children: string }) {
  const [first] = useState(children);
  return (
    <p className="only-read" role="alert">
      {first}
    </p>
  );
}

/** The seconds that are left until then. */
function useCountdown(until: number | undefined, onOver?: () => void): number {
  const seconds = () => Math.max(0, Math.ceil(((until ?? 0) - Date.now()) / 1000));
  const [left, setLeft] = useState(seconds);
  const over = useRef(onOver);
  useLayoutEffect(() => {
    over.current = onOver;
  });
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const now = seconds();
      setLeft(now);
      if (now > 0) timer = setTimeout(tick, (((until ?? 0) - Date.now()) % 1000) + 20);
      else if (until) over.current?.();
    };
    tick();
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until]);
  return left;
}

/** The keys under the squares. The place beside the zero is empty, or has a word of its own on it. */
export const Keys = ({
  onKey,
  closed,
  spare,
}: {
  onKey: (key: string) => void;
  closed?: boolean;
  spare?: ReactNode;
}) => (
  <div className="keys" data-resting={closed || undefined}>
    {KEYS.map((key) =>
      key === "spare" ? (
        <Fragment key={key}>{spare ?? <span />}</Fragment>
      ) : (
        <button
          key={key}
          type="button"
          className={key === "Delete" ? "word" : undefined}
          aria-disabled={closed || undefined}
          onClick={() => onKey(key)}
        >
          {key}
        </button>
      ),
    )}
  </div>
);

/** What a keyboard types while a pad is on show: the digits, and what takes one back. */
export function keysTyped(press: (key: string) => void): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (/^\d$/.test(event.key)) press(event.key);
    else if (event.key === "Backspace") press("Delete");
  };
  addEventListener("keydown", onKey);
  return () => removeEventListener("keydown", onKey);
}

/** How long to wait: to the second for as long as somebody would stay for it. */
export function waitWords(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  const [minutes, rest] = [Math.floor(seconds / 60), seconds % 60];
  if (seconds < 60) return seconds === 1 ? "a second" : `${seconds} seconds`;
  return `${minutes}:${String(rest).padStart(2, "0")} minutes`;
}
