"use client";

// A slip of paper at the foot of the page (spec 23): what has happened that the owner may want to
// do something about. One at a time; nothing on the page moves for it.
import { useEffect, useLayoutEffect, useRef } from "react";
import { slipIn, slipOut } from "@feed/press";

export interface SlipOf {
  /** What it is about: a newer slip about the same thing takes its place without a word. */
  about: string;
  text: string;
  action?: { name: string; run: () => void };
  /** How long it stays, in milliseconds. Left out: until it is answered. */
  stays?: number;
}

/** How long a slip that offers to undo something stays. */
export const UNDO_MS = 6000;

export function Slip({ slip, onGone }: { slip: SlipOf; onGone: () => void }) {
  const paper = useRef<HTMLDivElement>(null);
  const gone = useRef(onGone);
  gone.current = onGone;
  const leave = async () => {
    if (paper.current) await slipOut(paper.current);
    gone.current();
  };
  useLayoutEffect(() => void slipIn(paper.current as HTMLDivElement), []);
  useEffect(() => {
    if (slip.stays === undefined) return;
    const timer = setTimeout(() => void leave(), slip.stays);
    return () => clearTimeout(timer);
  }, [slip.stays]);
  return (
    <div className="slip" ref={paper}>
      <span>{slip.text}</span>
      {slip.action ? (
        <button
          type="button"
          onClick={() => {
            void leave();
            slip.action?.run();
          }}
        >
          {slip.action.name}
        </button>
      ) : null}
      {slip.stays === undefined && (
        <button
          type="button"
          className="away"
          aria-label="Put this away"
          onClick={() => void leave()}
        >
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      )}
    </div>
  );
}
