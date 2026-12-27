"use client";

// The slip at the head of the page in demo mode (spec 18): it says that this is the demo, leads out
// of it, and has the journeys: all of Feed, as walks through it that go by themselves.
import { type ComponentType, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { move, moveAway, setPace } from "@feed/press";
import { demoMode, TO_SIGN_IN } from "@/lib/client/demo";
import { journal } from "@/lib/client/journal";
import { applyTheme, type Theme } from "@/lib/client/theme";
import { hold, wind } from "@/lib/demo/clock";
import { exitDemo, hideCard, JOURNEY, showCard } from "@/lib/demo/door";
import { passcode, server } from "@/lib/demo/server";
import {
  freshLock,
  makeWorld,
  nextJournal,
  nextWritten,
  signal,
  whereabouts,
} from "@/lib/demo/world";
import { addressOf } from "@/lib/edition/address";
import { putAway } from "@/lib/edition/keyboard";
import { isWide, lift, minding, noHand, paced, quick, rest, settled, there } from "./hand";
import {
  type AppHands,
  type Hands,
  type Journey,
  JOURNEYS,
  type Moment,
  type Over,
} from "./journeys";
import "./demo.css";

const PAGES: Record<Over, () => Promise<ComponentType>> = {
  setup: () => import("../edition/setup").then((found) => found.Setup),
  "sign in": () => import("../edition/sign-in").then((found) => found.SignIn),
};

/** Where a journey is, for the page after this one. */
interface At {
  journey: number;
  moment: number;
  /** The next one follows it, and so on to the last. */
  on: boolean;
  /** How it was before: a journey has a day and a night of its own. */
  theme: Theme;
  /** What could not be done: a test looks here. */
  missed: string[];
}
const readAt = () => JSON.parse(sessionStorage.getItem(JOURNEY) ?? "null") as At | null;
const keepAt = (change: Partial<At>) =>
  sessionStorage.setItem(JOURNEY, JSON.stringify({ ...readAt(), ...change }));
/** What the last ones could not do, once they have ended. */
const MISSED = "fd-demo-missed";
/** Where "Play all" was stopped. */
const LEFT = "fd-demo-left";
/** The list is open on the page that comes after the last journey. */
const LIST = "fd-demo-list";

/** Long enough to read it, before anything happens. */
const readingTime = (words: string) => Math.min(3000, 700 + words.length * 26);
const HOLD_MS = 2000;
const CARD_MS = 3000;

/** The app has read its journal and shows what it was opened at. */
async function begun(): Promise<void> {
  const isHere = () => document.querySelector("html:not([data-arriving]) .stage[data-sync]");
  for (let i = 0; i < 250 && !isHere(); i++) await new Promise((done) => setTimeout(done, 40));
}

export function DemoSlip({ app }: { app: AppHands }) {
  const slip = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLElement>(null);
  const line = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState<{ Page: ComponentType; nth: number }>();
  const [asks, setAsks] = useState(false);
  const nth = useRef(0);
  /** The journey that plays, what is said, and whether it stands still. */
  const [plays, setPlays] = useState<{ journey: number; moment: number }>();
  const [isHeld, setIsHeld] = useState(false);
  /** Counts what was started: one that is no longer the last stops at its next step. */
  const turn = useRef(0);
  const unwind = useRef<() => void>(undefined);

  const lay = async (page: Over | undefined) => {
    if (!page) return setOver(undefined);
    const Page = await PAGES[page]();
    flushSync(() => setOver({ Page, nth: ++nth.current }));
    await there(".demo-over .view");
  };

  // ── Playing ──────────────────────────────────────────────────────────────

  /**
   * The phone does not go dark while it is only looked at. (Safari allows this to a page that has
   * been touched, and a journey opens some anew: the list says what to do.)
   */
  const stayLight = () => void navigator.wakeLock?.request("screen").catch(() => undefined);
  const stand = (is: boolean) => {
    hold(is);
    setIsHeld(is);
    stayLight();
  };
  /** Opens a journey: a sheet with its name comes over the page, and the app is opened anew under it. */
  const begin = async (journey: number, on: boolean, theme: Theme, missed: string[] = []) => {
    const next = JOURNEYS[journey] as Journey;
    turn.current++;
    unwind.current?.();
    sessionStorage.setItem(
      JOURNEY,
      JSON.stringify({ journey, moment: 0, on, theme, missed } satisfies At),
    );
    showCard(next.name, `${journey + 1} of ${JOURNEYS.length}\n${next.about}`);
    await new Promise((done) => setTimeout(done, 620 * quick()));
    // The sheet itself gets dark, or light, before what is under it is another page.
    const { dataset } = document.documentElement;
    const was = document.querySelector<HTMLElement>(".stage")?.dataset.theme;
    const wear = () => applyTheme(next.night ? "night" : "day");
    wear();
    // (The app that is left may still be reading its own setting, and put that back.)
    addEventListener("pagehide", wear, { once: true });
    if (was !== dataset.theme) await new Promise((done) => setTimeout(done, 460 * quick()));
    freshLock();
    sessionStorage.removeItem("fd-place-here");
    nextJournal(next.journal);
    nextWritten(next.written?.() ?? []);
    location.assign(addressOf(next.at ?? { view: "write" }));
  };
  /** Plays what this page was opened for. */
  const play = async ({ journey, moment: from, on, theme }: At) => {
    const mine = ++turn.current;
    const still = () => mine === turn.current;
    const { moments, ready } = JOURNEYS[journey] as Journey;
    const since = performance.now();
    stayLight();
    unwind.current = wind();
    const unmind = minding();
    // Safari lets a page copy only when a finger has pressed. (And what the owner has copied stays.)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.resolve() },
      configurable: true,
    });
    const before = unwind.current;
    unwind.current = () => {
      unwind.current = undefined;
      unmind();
      Reflect.deleteProperty(navigator, "clipboard");
      noHand();
      before();
      setPace(1);
    };
    paced();
    let leaving = false;
    const hands: Hands = {
      ...app,
      over: lay,
      leaves: ({ journal: after = JOURNEYS[journey]?.journal, written } = {}) => {
        leaving = true;
        nextJournal(after ?? "years");
        if (written) nextWritten(written);
        keepAt({ moment: at + 1 });
      },
    };
    let at = from;
    flushSync(() => setPlays({ journey, moment: Math.max(0, from - 1) }));
    try {
      await begun();
      if (from === 0) await ready?.(hands);
    } catch (error) {
      keepAt({ missed: [...(readAt()?.missed ?? []), `${journey + 1}: ${String(error)}`] });
    }
    if (!still()) return;
    if (from === 0) {
      // A page that comes with a movement of its own has made it, under the sheet.
      await settled();
      await rest(CARD_MS - (performance.now() - since) / quick());
      hideCard();
      await rest(700);
    } else {
      // What was done by leaving the last page is looked at here.
      await settled();
      await rest((moments[from - 1] as Moment).hold ?? HOLD_MS);
    }
    for (; at < moments.length; at++) {
      const moment = moments[at] as Moment;
      if (moment.touch && isWide()) continue;
      if (!still()) return;
      flushSync(() => setPlays({ journey, moment: at }));
      paced();
      await rest(readingTime(moment.says));
      if (!still()) return;
      try {
        await moment.does?.(hands);
      } catch (error) {
        if (!still()) return;
        const { name } = JOURNEYS[journey] as Journey;
        keepAt({
          missed: [...(readAt()?.missed ?? []), `${name}, "${moment.says}": ${String(error)}`],
        });
        leaving = false;
      }
      // The page goes, and the next one goes on from here.
      if (leaving) return;
      lift();
      await settled();
      await rest(moment.hold ?? HOLD_MS);
    }
    if (!still()) return;
    if (on && journey + 1 < JOURNEYS.length)
      return begin(journey + 1, on, theme, readAt()?.missed ?? []);
    end(journey, true);
  };
  /** Ends it, and leaves one where one is. */
  const end = (journey: number, isOver: boolean) => {
    const was = readAt();
    turn.current++;
    unwind.current?.();
    setIsHeld(false);
    sessionStorage.setItem(MISSED, JSON.stringify(was?.missed ?? []));
    if (was?.on && !isOver) sessionStorage.setItem(LEFT, String(journey));
    else sessionStorage.removeItem(LEFT);
    sessionStorage.removeItem(JOURNEY);
    // A field brings its keyboard up again (see DEMO_SCRIPT).
    (document.activeElement as HTMLElement | null)?.blur();
    for (const each of document.querySelectorAll("[inputmode=none]"))
      each.removeAttribute("inputmode");
    // Everything around the app is well again.
    Object.assign(server, {
      behind: 0,
      byItself: true,
      reset: false,
      isLost: false,
      wrong: undefined,
      slow: 140,
      troubles: [],
    });
    whereabouts.refuse = false;
    if (!navigator.onLine) signal(true);
    const theme = was?.theme ?? "system";
    applyTheme(theme);
    void journal().then((store) => store.setSettings({ theme }));
    flushSync(() => setPlays(undefined));
    if (isOver) show();
  };

  // Before it is painted, or it would be seen in its place for a frame first.
  const playing = plays !== undefined;
  useLayoutEffect(() => {
    if (slip.current && !playing)
      void move(
        slip.current,
        [{ transform: "translateY(-70px)" }, { transform: "none" }],
        340,
        "cover",
      );
  }, [playing]);
  useEffect(() => {
    makeWorld();
    const at = readAt();
    delete document.documentElement.dataset.bar;
    if (at) void play(at);
    else {
      hideCard();
      if (sessionStorage.getItem(LIST)) show();
      sessionStorage.removeItem(LIST);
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
    // Where a passcode is asked for, the slip says it.
    const look = () => setAsks(document.querySelector(".lock-sheet:not([hidden])") !== null);
    look();
    const watching = new MutationObserver(look);
    watching.observe(document.querySelector(".stage") as Element, {
      childList: true,
      subtree: true,
      attributeFilter: ["hidden"],
    });
    return () => {
      removeEventListener(TO_SIGN_IN, signIn);
      watching.disconnect();
      unwind.current?.();
    };
    // Once: what is played asks for the newest of what it needs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  const show = () => {
    if (open) return void close();
    flushSync(() => setOpen(true));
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
  };
  const start = (journey: number, on: boolean) => {
    void close();
    void begin(journey, on, (document.documentElement.dataset.theme ?? "system") as Theme);
  };

  const left = open ? Number(sessionStorage.getItem(LEFT) ?? 0) : 0;
  const journey = plays && (JOURNEYS[plays.journey] as Journey);
  const goTo = (to: number) => {
    const { on = false, theme = "system", missed = [] } = readAt() ?? {};
    setIsHeld(false);
    void begin(to, on, theme, missed);
  };
  return (
    <>
      {over && (
        <div className="demo-over stage" key={over.nth}>
          <over.Page />
        </div>
      )}
      {open && (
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
          <h2 className="title">Journeys</h2>
          <p className="say">
            All of Feed, as you would come by it. They play by themselves. Touch the page, and it
            stands still.
          </p>
          <div className="demo-keys">
            <button type="button" className="key demo-all" onClick={() => start(0, true)}>
              Play all
            </button>
            {left > 0 && (
              <button type="button" className="key" onClick={() => start(left, true)}>
                Go on with {left + 1}, {JOURNEYS[left]?.name}
              </button>
            )}
          </div>
          <ol>
            {JOURNEYS.map(({ name, about }, i) => (
              <li key={name}>
                <button type="button" className="demo-journey" onClick={() => start(i, false)}>
                  <b>{i + 1}</b>
                  <span>
                    {name}
                    <small>{about}</small>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <p className="note">
            A phone goes dark on its own: make its Auto-Lock longer before you play all.
            {" The demo’s passcode is "}
            {passcode.now}.
          </p>
        </section>
      )}
      {/* (Over everything but the bar, so that nothing is pressed by mistake.) */}
      {plays &&
        createPortal(
          <button
            type="button"
            className="demo-pane"
            data-journey
            aria-label={isHeld ? "Go on" : "Stand still"}
            tabIndex={-1}
            onClick={() => stand(!isHeld)}
          >
            {isHeld && <span>Touch to go on</span>}
          </button>,
          document.body,
        )}
      {plays && journey && (
        <div
          className="demo-slip playing"
          key="journey"
          data-journey
          role="region"
          aria-label="The journey"
        >
          <p aria-live="polite">
            <span key={plays.moment}>{journey.moments[plays.moment]?.says}</span>
          </p>
          <button
            type="button"
            className="sign"
            aria-label="From its beginning"
            onClick={() => goTo(plays.journey)}
          >
            <Sign d="M6 5v14M19 5 9 12l10 7z" />
          </button>
          <button
            type="button"
            className="sign"
            aria-label={isHeld ? "Go on" : "Hold it"}
            onClick={() => stand(!isHeld)}
          >
            <Sign d={isHeld ? "M8 5v14l11-7z" : "M8 5v14M16 5v14"} />
          </button>
          <button
            type="button"
            className="sign"
            aria-label="The next journey"
            disabled={plays.journey + 1 >= JOURNEYS.length}
            onClick={() => goTo(plays.journey + 1)}
          >
            <Sign d="M5 5l10 7-10 7zM18 5v14" />
          </button>
          <button
            type="button"
            className="sign"
            aria-label="Stop here"
            onClick={() => end(plays.journey, false)}
          >
            <Sign d="M6 6l12 12M18 6 6 18" />
          </button>
          <i
            ref={line}
            className="far"
            style={{ transform: `scaleX(${(plays.moment + 1) / journey.moments.length})` }}
          />
        </div>
      )}
      {/* (Another width is another slip: one that grew would move under a finger.) */}
      {!plays && (
        <div
          className="demo-slip"
          key={String(asks)}
          ref={slip}
          role="region"
          aria-label="The demo"
        >
          <p>{asks ? `Code: ${passcode.now}` : "Demo"}</p>
          <button type="button" className="show" aria-expanded={open} onClick={show}>
            {open ? "Close" : "Journeys"}
          </button>
          {demoMode() !== "only" && (
            <button type="button" className="out" onClick={exitDemo}>
              Exit
            </button>
          )}
        </div>
      )}
    </>
  );
}

const Sign = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);
