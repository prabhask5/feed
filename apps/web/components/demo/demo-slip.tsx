"use client";

// The slip at the head of the page in demo mode (spec 18): it says that this is the demo, leads out
// of it, and has a list of everything that is not come by just by looking around.
import { type ComponentType, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { move, moveAway, setPace } from "@feed/press";
import { applyTheme, type Theme } from "@/lib/client/theme";
import { demoMode, TO_SIGN_IN } from "@/lib/client/demo";
import { exitDemo } from "@/lib/demo/door";
import { passcode } from "@/lib/demo/server";
import { makeWorld, opened } from "@/lib/demo/world";
import {
  ALONE,
  andThen,
  ANEW,
  type AppHands,
  clear,
  begun,
  covered,
  isLeaving,
  type Hands,
  openFor,
  OPENS,
  type Over,
  reopen,
  type Scene,
  SCENES,
} from "./scenes";
import { type Guide, settled, type Step, TOUR } from "./tour";
import "./demo.css";

const PAGES: Record<Over, () => Promise<ComponentType>> = {
  setup: () => import("../edition/setup").then((found) => found.Setup),
  "sign in": () => import("../edition/sign-in").then((found) => found.SignIn),
};
const PACE = "fd-demo-pace";
const SLOWLY = 5;
/** Where the tour is, for the page after this one: which step, and whether that has been done. */
const AT = "fd-demo-tour";
interface At {
  step: number;
  done: boolean;
  /** How it was before the tour, which has a day and a night of its own. */
  theme: Theme;
  /** Steps that could not be done. */
  missed: string[];
}
const readAt = () => JSON.parse(sessionStorage.getItem(AT) ?? "null") as At | null;
const keepAt = (change: Partial<At>) =>
  sessionStorage.setItem(AT, JSON.stringify({ ...readAt(), ...change }));
/** What the last tour could not do: a test looks here. */
const MISSED = "fd-demo-missed";
/** Where one left off. */
const LEFT = "fd-demo-left";
/** What the page that the tour begins on was opened for. */
const TOURS = "everything";
/** A test goes through it in a hurry: how fast, or 0. */
const quickly = () => Number(sessionStorage.getItem("fd-demo-quick") ?? 0);
const hurry = () => quickly() || 1;

export function DemoSlip({ app }: { app: AppHands }) {
  const slip = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState<string>();
  const [over, setOver] = useState<{ Page: ComponentType; nth: number }>();
  const [asks, setAsks] = useState(false);
  const [slow, setSlow] = useState(false);
  const nth = useRef(0);
  /** The scene that plays. One that is no longer it stops at its next step. */
  const turn = useRef(0);
  /** The step of the tour that plays, if it does. */
  const [at, setAt] = useState<number>();
  const [isHeld, setIsHeld] = useState(false);
  const held = useRef(false);

  const lay = async (page: Over) => {
    const Page = await PAGES[page]();
    flushSync(() => setOver({ Page, nth: ++nth.current }));
  };
  const play = async (name: string, isAnew = false) => {
    const [group, scenes] = Object.entries(SCENES).find(([, each]) => name in each) ?? [];
    const scene = scenes?.[name];
    if (!group || !scene) return;
    setLast(name);
    await perform(name, scene, ALONE.has(group), isAnew, ++turn.current);
  };
  /** Has a scene happen. It may leave the page, for one that has nothing left on it of the last. */
  const perform = async (
    name: string,
    scene: Scene,
    anywhere: boolean,
    isAnew: boolean,
    mine: number,
  ) => {
    if (OPENS.has(scene)) return void scene({} as Hands);
    // What the last one left behind that cannot be put right from here goes with the page.
    const beneath = !anywhere && (over !== undefined || opened() !== "years");
    if (isLeaving() || (!isAnew && (covered() || beneath || ANEW.has(name)))) return openFor(name);
    const still = () => {
      if (mine !== turn.current) throw new Error("Another scene was chosen.");
    };
    try {
      // On a page that has just been opened, what it opened with comes first.
      await begun();
      still();
      await clear(still);
      flushSync(() => setOver(undefined));
      await scene({
        ...app,
        over: lay,
        go: async (place) => {
          still();
          await app.go(place);
        },
        pause: async (ms) => {
          await rest(ms, mine);
          still();
        },
      });
    } catch (error) {
      // (One that was cut short may miss what it was about to press.)
      if (mine === turn.current) throw error;
    }
  };

  // ── Play everything ──────────────────────────────────────────────────────

  /** Waits, for as long as the tour is held as well. Shorter when a test hurries it. */
  const rest = async (ms: number, mine: number) => {
    await new Promise((done) => setTimeout(done, ms * hurry()));
    while (held.current && mine === turn.current) await new Promise((done) => setTimeout(done, 80));
  };
  const hold = (is: boolean) => {
    held.current = is;
    setIsHeld(is);
    // The phone does not go dark while it is only looked at. (Safari allows this only to a page that
    // has been touched, and the film opens some anew: the list says so.)
    void navigator.wakeLock?.request("screen").catch(() => undefined);
  };
  /** Plays all of it, from a step on. `opened`: on a page that was opened for that step. */
  const tour = async (from: number, opened?: "for it" | "by it") => {
    const mine = ++turn.current;
    let how = opened;
    setLast(undefined);
    hold(false);
    for (let step = from; step < TOUR.length; step++) {
      const { name, run, scene, on, hold: ms = 1300, anywhere = false, touch } = TOUR[step] as Step;
      const wide = matchMedia("(min-width: 900px)").matches;
      if (touch && wide) continue;
      flushSync(() => setAt(step));
      if (how !== "by it") {
        const group = Object.entries(SCENES).find(([, each]) => (scene ?? "") in each);
        const plays: Scene =
          (on
            ? async (to: Hands) => {
                await to.go(on);
                await settled();
                await group?.[1][scene as string]?.(to);
              }
            : group?.[1][scene as string]) ??
          ((to) =>
            run?.({
              ...to,
              leaves: () => keepAt({ step, done: true }),
              wide,
            } satisfies Guide));
        // (A scene that is the app opened anew is done by opening it.)
        keepAt({ step, done: OPENS.has(plays) });
        try {
          await perform(
            scene ?? name,
            plays,
            anywhere || ALONE.has(group?.[0] ?? ""),
            how === "for it",
            mine,
          );
        } catch (error) {
          keepAt({ missed: [...(readAt()?.missed ?? []), `${name}: ${String(error)}`] });
        }
      }
      how = undefined;
      if (mine !== turn.current) return;
      // The page goes, and the next one goes on from here.
      if (isLeaving()) return;
      if (readAt()?.done) {
        await new Promise((gone) => setTimeout(gone, 15_000));
        keepAt({ done: false, missed: [...(readAt()?.missed ?? []), name] });
      }
      await settled();
      await rest(ms, mine);
      if (mine !== turn.current) return;
    }
    endTour();
  };
  const startTour = (from: number) => {
    void close();
    const theme = (document.documentElement.dataset.theme ?? "system") as Theme;
    sessionStorage.setItem(AT, JSON.stringify({ step: from, done: false, theme, missed: [] }));
    sessionStorage.removeItem(LEFT);
    // It begins by day, on a page of its own.
    applyTheme("day");
    reopen("years", { view: "write" }, TOURS);
  };
  const endTour = () => {
    const was = readAt();
    turn.current++;
    if (at !== undefined && at < TOUR.length - 1) sessionStorage.setItem(LEFT, String(at));
    sessionStorage.setItem(MISSED, JSON.stringify(was?.missed ?? []));
    sessionStorage.removeItem(AT);
    applyTheme(was?.theme ?? "system");
    setAt(undefined);
    reopen("years");
  };

  // Before it is painted, or it would be seen in its place for a frame first.
  useLayoutEffect(() => {
    if (slip.current)
      void move(
        slip.current,
        [{ transform: "translateY(-70px)" }, { transform: "none" }],
        340,
        "cover",
      );
  }, []);
  useEffect(() => {
    makeWorld();
    if (sessionStorage.getItem(PACE)) {
      setPace(SLOWLY);
      setSlow(true);
    }
    const going = readAt();
    const asked = andThen();
    if (going) {
      if (quickly()) setPace(quickly());
      // What was done by leaving the last page is looked at here; any other is done here.
      const { step, done } = going;
      keepAt({ done: false });
      void (done
        ? // (Not every page that it opens on has a quiet line to begin with.)
          Promise.race([begun(), new Promise((done) => setTimeout(done, 5000))]).then(() =>
            tour(step, "by it"),
          )
        : tour(step, asked === TOURS ? undefined : "for it"));
    }
    const then =
      (going ? undefined : asked) ??
      (
        { "/demo/setup": "Setting up, from the first sheet", "/demo/signin": "Signing in" } as const
      )[location.pathname as "/demo/setup"];
    if (then && !going) void play(then, true);
    const signIn = () => void play("Signing in");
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
      setPace(1);
    };
    // Once: what is played asks for the newest of what it needs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const left = open ? Number(sessionStorage.getItem(LEFT) ?? 0) : 0;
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
  const choose = async (name: string) => {
    // (The scene does not wait for the list to go: the last one chosen is the one that plays.)
    void close();
    await play(name);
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
          aria-label="Show me"
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") void close();
          }}
        >
          <h2 className="title">Show me</h2>
          <p className="say">
            What you would not come by just by looking around. The passcode is {passcode.now}.
          </p>
          <div className="demo-keys">
            <button type="button" className="key demo-all" onClick={() => startTour(0)}>
              Play everything
            </button>
            {left > 0 && (
              <button type="button" className="key" onClick={() => startTour(left)}>
                Go on from {left + 1}
              </button>
            )}
            <button
              type="button"
              className="key"
              aria-pressed={slow}
              onClick={() => {
                setSlow(!slow);
                setPace(slow ? 1 : SLOWLY);
                if (slow) sessionStorage.removeItem(PACE);
                else sessionStorage.setItem(PACE, "slow");
              }}
            >
              {slow ? "In slow motion" : "Slow motion"}
            </button>
          </div>
          <p className="say demo-note">
            It takes about eight minutes. Touch the page to hold it. A phone goes dark on its own,
            so make its Auto-Lock longer first.
          </p>
          {Object.entries(SCENES).map(([group, scenes]) => (
            <div key={group} role="group" aria-label={group}>
              <h3>{group}</h3>
              {Object.keys(scenes).map((name) => (
                <button
                  type="button"
                  key={name}
                  className="demo-scene"
                  aria-pressed={name === last}
                  onClick={() => void choose(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          ))}
          <h3>By themselves</h3>
          <a className="demo-scene" href="/demo/design/press">
            Every movement, paper, size and picture
          </a>
        </section>
      )}
      {/* (Touched, the page holds still. Held, it is all there to be pressed.) */}
      {at !== undefined && !isHeld && (
        <div className="demo-pane" aria-hidden="true" onClick={() => hold(true)} />
      )}
      {at !== undefined && (
        <div className="demo-slip touring" key="tour" role="region" aria-label="The demo">
          <p>
            {at + 1}/{TOUR.length} · {TOUR[at]?.name}
          </p>
          <button
            type="button"
            className="sign"
            aria-label="The one before"
            onClick={() => void tour(Math.max(0, at - 1))}
          >
            <Sign d="M14 5 7 12l7 7M18 5l-7 7 7 7" />
          </button>
          <button
            type="button"
            className="sign"
            aria-label={isHeld ? "Go on" : "Hold it"}
            onClick={() => hold(!isHeld)}
          >
            <Sign d={isHeld ? "M8 5v14l11-7z" : "M8 5v14M16 5v14"} />
          </button>
          <button
            type="button"
            className="sign"
            aria-label="The next one"
            onClick={() => (at < TOUR.length - 1 ? void tour(at + 1) : endTour())}
          >
            <Sign d="m10 5 7 7-7 7M6 5l7 7-7 7" />
          </button>
          <button type="button" className="out" onClick={endTour}>
            Stop
          </button>
        </div>
      )}
      {/* (Another width is another slip: one that grew would move under a finger.) */}
      <div
        className="demo-slip"
        hidden={at !== undefined}
        key={`${asks} ${last === undefined}`}
        ref={slip}
        role="region"
        aria-label="The demo"
      >
        <p>{asks ? `Code: ${passcode.now}` : "Demo"}</p>
        {last && !open && (
          <button type="button" onClick={() => void play(last)}>
            Again
          </button>
        )}
        <button type="button" className="show" aria-expanded={open} onClick={show}>
          {open ? "Close" : "Show me"}
        </button>
        {demoMode() !== "only" && (
          <button type="button" className="out" onClick={exitDemo}>
            Exit
          </button>
        )}
      </div>
    </>
  );
}

const Sign = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);
