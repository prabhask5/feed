"use client";

// Demo mode (spec 18): the sign, which says that this is the demo and leads out of it, and the journeys,
// which are all of Feed as walks through it that go by themselves. The page under them is the live
// one to the point: all of this floats over it, and collapses to a dot in its margin.
import { type ComponentType, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import { move, moveAway } from "@feed/press";
import { demoMode, TO_SIGN_IN } from "@/lib/client/demo";
import { journal } from "@/lib/client/journal";
import { exitDemo, hideCard, SIGN } from "@/lib/demo/door";
import { passcode, server } from "@/lib/demo/server";
import { makeWorld, nextJournal } from "@/lib/demo/world";
import { putAway } from "@/lib/edition/keyboard";
import { Bar } from "./bar";
import { there } from "./hand";
import { type AppHands, JOURNEYS, type Over } from "./journeys";
import { ENDED, lastLeft, player } from "./player";
import "./demo.css";

const PAGES: Record<Over, () => Promise<ComponentType>> = {
  setup: () => import("../edition/setup").then((found) => found.Setup),
  "sign in": () => import("../edition/sign-in").then((found) => found.SignIn),
};
const none = () => undefined;
/** The sign has been out of the way in this tab: it stays there until it is asked for. */
const DOT = "fd-demo-dot";

export function DemoSlip({ app }: { app: AppHands }) {
  const slip = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState<{ Page: ComponentType; nth: number }>();
  const [asks, setAsks] = useState(false);
  /** (It opens out of its dot as the demo begins.) */
  const [isDot, setIsDot] = useState(true);
  const nth = useRef(0);
  const playing = useSyncExternalStore(player.listen, player.now, none);

  const lay = async (page: Over | undefined) => {
    if (!page) return setOver(undefined);
    const Page = await PAGES[page]();
    flushSync(() => setOver({ Page, nth: ++nth.current }));
    await there(".demo-over .view");
  };

  const isPlaying = playing !== undefined;
  const fold = (isFolded: boolean) => {
    if (isFolded) sessionStorage.setItem(DOT, "");
    // Whoever is on it with keys goes on with what is left of it.
    const isOnIt = slip.current?.contains(document.activeElement);
    flushSync(() => setIsDot(isFolded));
    if (isOnIt)
      slip.current
        ?.querySelector<HTMLElement>(isFolded ? ".demo-dot" : ".show")
        ?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (sessionStorage.getItem(DOT) === null) requestAnimationFrame(() => fold(false));
    const unfold = () => fold(false);
    addEventListener(SIGN, unfold);
    return () => removeEventListener(SIGN, unfold);
  }, []);
  // It is out of the way as soon as the page is used. (But a passcode is typed with it in sight.)
  useEffect(() => {
    if (isDot || asks || isPlaying) return;
    const used = (event: Event) => {
      if (!slip.current?.contains(event.target as Node)) fold(true);
    };
    addEventListener("pointerdown", used, true);
    addEventListener("input", used, true);
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // (That is all it does: the page under it stays as it is.)
      event.stopPropagation();
      fold(true);
    };
    addEventListener("keydown", escape, true);
    return () => {
      removeEventListener("pointerdown", used, true);
      removeEventListener("input", used, true);
      removeEventListener("keydown", escape, true);
    };
  }, [isDot, asks, isPlaying]);
  // React puts the page's own title back when it comes to it, which may be late.
  useEffect(() => {
    const name = () => {
      if (document.title !== "Feed demo") document.title = "Feed demo";
    };
    const watch = new MutationObserver(name);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    name();
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    makeWorld();
    if (!player.resume({ ...app, over: lay })) {
      hideCard();
      const page = ({ "/demo/setup": "setup", "/demo/signin": "sign in" } as const)[
        location.pathname as "/demo/setup"
      ];
      if (page === "setup") {
        Object.assign(server, { stage: "connect" });
        // (What this page itself opens has been asked for by then.)
        void journal().then(() => nextJournal("empty"));
      }
      if (page) void lay(page);
    }
    const signIn = () => {
      // (It is a page of its own: the keyboard goes with the one before.)
      putAway();
      // It ends on a device that has none of the papers yet.
      nextJournal("arriving");
      void lay("sign in");
    };
    addEventListener(TO_SIGN_IN, signIn);
    addEventListener(ENDED, show);
    // Where a passcode is asked for, the sign says it.
    let was = false;
    const look = () => {
      const is = document.querySelector(".lock-sheet:not([hidden])") !== null;
      if (is === was) return;
      was = is;
      setAsks(is);
      setIsDot(!is);
    };
    look();
    const watching = new MutationObserver(look);
    watching.observe(document.querySelector(".stage") as Element, {
      childList: true,
      subtree: true,
      attributeFilter: ["hidden"],
    });
    return () => {
      removeEventListener(TO_SIGN_IN, signIn);
      removeEventListener(ENDED, show);
      watching.disconnect();
      player.leave();
    };
    // Once: what is played asks for the newest of what it needs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // What is typed meanwhile is not for the app: the space bar is a touch, and nothing else is anything.
  useEffect(() => {
    if (!isPlaying) return;
    const typed = (event: KeyboardEvent) => {
      if (!event.isTrusted || event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as Element).closest(".demo-bar") || event.key === "Tab") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === " " && !event.repeat) player.stand(!player.now()?.held);
    };
    addEventListener("keydown", typed, true);
    return () => removeEventListener("keydown", typed, true);
  }, [isPlaying]);

  const close = async () => {
    if (list.current)
      await moveAway(
        list.current,
        [{ opacity: 1 }, { opacity: 0, transform: "translateY(-14px)" }],
        160,
        "inOut",
      );
    setOpen(false);
  };
  function show(): void {
    // (The list goes back to the dot.)
    sessionStorage.setItem(DOT, "");
    flushSync(() => {
      setIsDot(true);
      setOpen(true);
    });
    if (!list.current) return;
    list.current.focus({ preventScroll: true });
    void move(
      list.current,
      [
        { opacity: 0, transform: "translateY(-26px)" },
        { opacity: 1, transform: "none" },
      ],
      240,
      "cover",
    );
  }
  const start = (journey: number, part?: number) => {
    void close();
    player.start(journey, part);
  };
  const left = open ? lastLeft() : null;
  return (
    <>
      {over && (
        <div className="demo-over stage" key={over.nth}>
          <over.Page />
        </div>
      )}
      {open && !playing && (
        <section
          className="demo-list"
          ref={list}
          tabIndex={-1}
          aria-label="Journeys"
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") void close();
          }}
        >
          <div className="top">
            <button type="button" className="text-key" onClick={() => void close()}>
              Close
            </button>
          </div>
          <h2 className="title">Journeys</h2>
          <p className="say">
            All of Feed, as you would come by it. They play by themselves. Touch the page, and it
            stands still.
          </p>
          <div className="demo-keys">
            <button type="button" className="key demo-all" onClick={() => start(0)}>
              Play all
            </button>
            {left && (
              <button type="button" className="key" onClick={() => start(left.journey, left.part)}>
                Go on with {left.journey + 1}, {JOURNEYS[left.journey]?.name}
              </button>
            )}
          </div>
          <ol>
            {JOURNEYS.map(({ name, about }, i) => (
              <li key={name}>
                <button type="button" className="demo-journey" onClick={() => start(i)}>
                  <b>{i + 1}</b>
                  <span>
                    {name}
                    <small>{about}</small>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      {/* (Over the page and what a journey puts on it, so it is the body's.) */}
      {playing &&
        createPortal(
          <>
            <button
              type="button"
              className="demo-pane"
              data-journey
              aria-label={playing.held ? "Go on, on the page" : "Stand still, on the page"}
              tabIndex={-1}
              onClick={() => player.stand(!playing.held)}
            >
              <span data-on={playing.held || undefined}>Touch to go on</span>
            </button>
            <Bar playing={playing} />
          </>,
          document.body,
        )}
      {!playing && !open && (
        <div
          className="demo-slip"
          ref={slip}
          role="region"
          aria-label="The demo"
          data-dot={isDot || undefined}
          data-asks={asks || undefined}
          onKeyDown={({ key }) => key === "Escape" && fold(true)}
        >
          <button
            type="button"
            className="demo-dot"
            aria-label="Open the sign"
            inert={!isDot}
            onClick={() => fold(false)}
          />
          <div className="sign" inert={isDot}>
            <p key={String(asks)}>{asks ? `Code: ${passcode.now}` : "Demo"}</p>
            <button type="button" className="show" onClick={show}>
              Journeys
            </button>
            {demoMode() !== "only" && (
              <button type="button" className="out" onClick={exitDemo}>
                Exit
              </button>
            )}
            <button
              type="button"
              className="fold"
              aria-label="Collapse"
              title="Collapse"
              onClick={() => fold(true)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M20 4l-6 6M14 5v5h5M4 20l6-6M10 19v-5H5" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
