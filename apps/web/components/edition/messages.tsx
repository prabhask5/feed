"use client";

// What the app says by itself (spec 23): a box at the foot of the page, one at a time, which moves
// nothing on it. And while there is no signal, a small sign that says so.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isStill, move, moveAway, signIn, slipIn, slipOut } from "@feed/press";
import { number } from "@feed/shared/edition/words";

export interface SlipOf {
  /** What it is about: a newer one about the same thing takes its place without a word. */
  about: string;
  text: string;
  /** What follows from it, in a line under it. */
  more?: string;
  /** The dot before it: something is away, is well again, or went wrong. */
  dot?: "lost" | "good" | "bad";
  action?: { name: string; run: () => void };
  /** How long it stays, in milliseconds. Left out: until it is answered or put away. */
  stays?: number;
  /** It says how things are, and not what has happened: it gives way to whatever else there is to say. */
  state?: true;
  /** It was put away. */
  onAway?: () => void;
}

/** How long one stays that only says something, and one that offers to undo it. */
export const STAYS_MS = 4000;
export const UNDO_MS = 6000;

const things = (many: number) => `${many} ${many === 1 ? "thing" : "things"}`;

/** What there is to say. The words are the same in all of the owner's apps. */
export const MESSAGES = {
  lost: (): SlipOf => ({
    about: "signal",
    text: "No signal.",
    more: "Your thoughts are kept here.",
    dot: "lost",
    stays: STAYS_MS,
  }),
  server: (again: () => void): SlipOf => ({
    about: "signal",
    text: "Your server isn’t answering.",
    more: "Nothing is lost. It keeps trying.",
    dot: "lost",
    state: true,
    action: { name: "Try now", run: again },
  }),
  back: (sent: number): SlipOf => ({
    about: "signal",
    text: "Back online.",
    more: sent > 0 ? `${sent} sent.` : undefined,
    dot: "good",
    stays: STAYS_MS,
  }),
  signedOut: (waiting: number, signIn: () => void): SlipOf => ({
    about: "signed out",
    text: "You are signed out.",
    more: waiting > 0 ? `Sign in to send ${things(waiting)}.` : "Sign in to go on.",
    state: true,
    action: { name: "Sign in", run: signIn },
  }),
  refused: (look: () => void): SlipOf => ({
    about: "refused",
    text: "A thought was not taken.",
    more: "It is kept here.",
    dot: "bad",
    action: { name: "Look", run: look },
  }),
  /** `come` is how many are new; none, when something on the page has changed. */
  more: (come: number, show: () => void): SlipOf => ({
    about: "more",
    text: come > 0 ? `${number(come)} more from another device.` : "Changed on another device.",
    action: { name: "Show", run: show },
  }),
  both: (look: () => void, onAway: () => void): SlipOf => ({
    about: "both",
    text: "Changed on two devices.",
    more: "Both are kept.",
    action: { name: "Look", run: look },
    onAway,
  }),
  thrownAway: (undo: () => void): SlipOf => ({
    about: "thrown away",
    text: "Thrown away.",
    stays: UNDO_MS,
    action: { name: "Undo", run: undo },
  }),
  said: (text: string): SlipOf => ({ about: "said", text, stays: STAYS_MS }),
  edition: (open: () => void): SlipOf => ({
    about: "new edition",
    text: "A new edition is ready.",
    action: { name: "Open it", run: open },
  }),
  home: (): SlipOf => ({
    about: "home screen",
    text: "Keep Feed as an app.",
    more: "Share, then Add to Home Screen.",
  }),
};

/** What can be undone comes first, then what there is to answer, and last how things are. */
const rank = (slip: SlipOf) => (slip.state ? 2 : slip.stays === undefined ? 1 : 0);
/** Puts one among those that wait. One that can be undone is said at once, over whatever was. */
export function queued(slips: SlipOf[], next: SlipOf): SlipOf[] {
  const others = slips.filter((each) => each.about !== next.about);
  const wasShown = slips[0]?.about === next.about;
  const at = others.findIndex((each) =>
    wasShown || rank(next) === 0 ? rank(each) >= rank(next) : rank(each) > rank(next),
  );
  return at < 0 ? [...others, next] : others.toSpliced(at, 0, next);
}

export function Messages({
  slip,
  sign,
  onGone,
}: {
  slip?: SlipOf;
  /** What the small sign says, while there is no signal. */
  sign?: string;
  onGone: (about: string) => void;
}) {
  // The box about the signal folds up into the sign. Until it does there is no sign.
  const [isFolding, setIsFolding] = useState(false);
  const said = slip?.about === "signal";
  useEffect(() => {
    if (!said) setIsFolding(false);
  }, [said]);
  return (
    <>
      {sign && (!said || isFolding) && <Sign text={sign} />}
      {slip && (
        <Slip
          key={slip.about + slip.text}
          slip={slip}
          folds={sign !== undefined && said}
          onFold={() => setIsFolding(true)}
          onGone={() => onGone(slip.about)}
        />
      )}
    </>
  );
}

function Sign({ text }: { text: string }) {
  const at = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => void signIn(at.current as HTMLElement), []);
  return (
    <p className="no-signal" ref={at} key={text}>
      {text}
    </p>
  );
}

function Slip({
  slip,
  folds,
  onFold,
  onGone,
}: {
  slip: SlipOf;
  folds: boolean;
  onFold: () => void;
  onGone: () => void;
}) {
  const paper = useRef<HTMLDivElement>(null);
  const latest = useRef({ folds, onFold, onGone });
  latest.current = { folds, onFold, onGone };
  const leave = async (isOver = false) => {
    const at = paper.current;
    if (at && isOver && latest.current.folds) {
      latest.current.onFold();
      await moveAway(
        at,
        [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: "scale(.44, .62)" },
        ],
        360,
        "inOut",
      );
    } else if (at) await slipOut(at);
    latest.current.onGone();
  };
  useLayoutEffect(() => void slipIn(paper.current as HTMLDivElement), []);
  useEffect(() => {
    if (slip.stays === undefined) return;
    const timer = setTimeout(() => void leave(true), slip.stays);
    return () => clearTimeout(timer);
  }, [slip.stays]);
  return (
    <div className="slip" ref={paper} data-dot={slip.dot}>
      <span>
        {slip.text}
        {slip.more && <small>{slip.more}</small>}
      </span>
      {slip.action && (
        <button
          type="button"
          onClick={() => {
            void leave();
            slip.action?.run();
          }}
        >
          {slip.action.name}
        </button>
      )}
      {slip.stays === undefined && !slip.state && (
        <button
          type="button"
          className="away"
          aria-label="Put this away"
          onClick={() => {
            slip.onAway?.();
            void leave();
          }}
        >
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      )}
      {/* How long there is still for undoing it. */}
      {slip.action && slip.stays !== undefined && (
        <i style={{ animationDuration: `calc(${slip.stays}ms * var(--pace))` }} />
      )}
    </div>
  );
}

/** Something has changed in its place: a line of light around it, for a moment. */
export async function glow(at: Element | null | undefined): Promise<void> {
  if (!at || document.visibilityState !== "visible") return;
  const light = document.createElement("i");
  light.className = "glow";
  light.ariaHidden = "true";
  at.append(light);
  // (Without movement it is there, and goes.)
  if (isStill()) await new Promise((done) => setTimeout(done, 1900));
  await move(
    light,
    [
      { opacity: 0, transform: "scale(1.05)" },
      { opacity: 1, transform: "none", offset: 0.18 },
      { opacity: 1, transform: "none", offset: 0.6 },
      { opacity: 0, transform: "none" },
    ],
    1900,
    "out",
  );
  light.remove();
}
