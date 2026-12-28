"use client";

// Asking first (spec 23): what cannot be undone is asked in a window, which slides up from the foot of
// a phone and stands in the middle of a computer's page. What can be undone does not ask.
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { move, moveAway } from "@feed/press";
import { Key } from "./parts";

interface Question {
  question: string;
  /** What happens, in a line. */
  about: string;
  /** What the key says that does it: the verb itself. */
  verb: string;
}

/** The window, to be put on the page, and a way to ask. It answers whether to go on. */
export function useAsk(): [ReactNode, (question: Question) => Promise<boolean>] {
  const [asked, setAsked] = useState<Question & { answer: (is: boolean) => void }>();
  const ask = (question: Question) =>
    new Promise<boolean>((done) =>
      setAsked({
        ...question,
        answer: (is) => {
          setAsked(undefined);
          done(is);
        },
      }),
    );
  return [asked && <Asking key={asked.question} {...asked} />, ask];
}

const isWide = () => matchMedia("(min-width: 900px)").matches;

function Asking({ question, about, verb, answer }: Question & { answer: (is: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const isLeaving = useRef(false);
  const [stage] = useState(() => document.querySelector(".stage") as HTMLElement);
  useLayoutEffect(() => {
    const at = box.current as HTMLDivElement;
    const was = document.activeElement as HTMLElement | null;
    // Nothing behind it can be reached.
    const behind = ([...stage.children] as HTMLElement[]).filter(
      (each) => !each.inert && !each.contains(at),
    );
    for (const each of behind) each.inert = true;
    at.focus({ preventScroll: true });
    void move(shade.current as Element, [{ opacity: 0 }, { opacity: 1 }], 260);
    void move(
      at,
      isWide()
        ? [
            { opacity: 0, transform: "translateY(4%)" },
            { opacity: 1, transform: "none" },
          ]
        : [{ transform: "translateY(110%)" }, { transform: "none" }],
      isWide() ? 260 : 420,
      "settle",
    );
    return () => {
      for (const each of behind) each.inert = false;
      was?.focus({ preventScroll: true });
    };
  }, [stage]);
  const leave = async (is: boolean) => {
    if (isLeaving.current) return;
    isLeaving.current = true;
    await Promise.all([
      moveAway(shade.current as Element, [{ opacity: 1 }, { opacity: 0 }], 220),
      moveAway(
        box.current as Element,
        [
          { opacity: 1, transform: "none" },
          isWide() ? { opacity: 0 } : { opacity: 1, transform: "translateY(110%)" },
        ],
        220,
        "fall",
      ),
    ]);
    answer(is);
  };
  return createPortal(
    <div className="asking">
      <div className="asking-shade" ref={shade} onClick={() => void leave(false)} />
      <div
        className="asking-box"
        role="alertdialog"
        aria-modal="true"
        aria-label={question}
        aria-describedby="asking-about"
        tabIndex={-1}
        ref={box}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") void leave(false);
        }}
      >
        <h2>{question}</h2>
        <p className="say" id="asking-about">
          {about}
        </p>
        <div className="two-keys">
          <Key className="key danger" onClick={() => void leave(true)}>
            {verb}
          </Key>
          <Key onClick={() => void leave(false)}>Stay</Key>
        </div>
      </div>
    </div>,
    stage,
  );
}
