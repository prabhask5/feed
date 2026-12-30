"use client";

// What the app says by itself (spec 23): a box at the foot of the page, one at a time, which moves
// nothing on it. And while there is no signal, a small sign that says so.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isStill, move, moveAway, signIn, slipIn, slipOut } from "@feed/press";
import type { SlipOf } from "@/lib/edition/messages";

export function Messages({
  slip,
  kept,
  onGone,
}: {
  slip?: SlipOf;
  /** How many changes wait, while there is no signal. */
  kept?: number;
  onGone: (slip: SlipOf) => void;
}) {
  // The box about the signal folds up into the sign. Until it does there is no sign.
  const [isFolding, setIsFolding] = useState(false);
  const sign = kept === undefined ? "" : `No signal${kept > 0 ? `, ${kept} waiting` : ""}`;
  const said = slip?.about === "signal";
  useEffect(() => {
    if (!said) setIsFolding(false);
  }, [said]);
  return (
    <>
      {sign && (!said || isFolding) && <Sign text={sign} />}
      {slip && (
        <Slip
          key={slip.about + slip.text + (slip.of ?? "")}
          slip={slip}
          folds={sign !== "" && said}
          onFold={() => setIsFolding(true)}
          onGone={onGone}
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
  onGone: (slip: SlipOf) => void;
}) {
  const paper = useRef<HTMLDivElement>(null);
  const latest = useRef({ slip, folds, onFold, onGone });
  latest.current = { slip, folds, onFold, onGone };
  const leave = async (isOver = false) => {
    const at = paper.current;
    const said = latest.current.slip;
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
    // (Another about the same thing may have taken its place as it went.)
    latest.current.onGone(said);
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
        <i style={{ animationDuration: `calc(${slip.stays / 0.9}ms * var(--pace))` }} />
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
