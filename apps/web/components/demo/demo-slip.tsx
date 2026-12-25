"use client";

// The slip at the head of the page in demo mode (spec 18): it says that this is the demo, leads out
// of it, and has a list of everything that is not come by just by looking around.
import { type ComponentType, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { move, moveAway, setPace } from "@feed/press";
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
  SCENES,
} from "./scenes";
import "./demo.css";

const PAGES: Record<Over, () => Promise<ComponentType>> = {
  setup: () => import("../edition/setup").then((found) => found.Setup),
  "sign in": () => import("../edition/sign-in").then((found) => found.SignIn),
};
const PACE = "fd-demo-pace";
const SLOWLY = 5;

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

  const lay = async (page: Over) => {
    const Page = await PAGES[page]();
    flushSync(() => setOver({ Page, nth: ++nth.current }));
  };
  const play = async (name: string, isAnew = false) => {
    const [group, scenes] = Object.entries(SCENES).find(([, each]) => name in each) ?? [];
    const scene = scenes?.[name];
    if (!group || !scene) return;
    setLast(name);
    const mine = ++turn.current;
    if (OPENS.has(scene)) return void scene({} as Hands);
    // What the last one left behind that cannot be put right from here goes with the page.
    const beneath = !ALONE.has(group) && (over !== undefined || opened() !== "years");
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
          await new Promise((done) => setTimeout(done, ms));
          still();
        },
      });
    } catch (error) {
      // (One that was cut short may miss what it was about to press.)
      if (mine === turn.current) throw error;
    }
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
    const then =
      andThen() ??
      (
        { "/demo/setup": "Setting up, from the first sheet", "/demo/signin": "Signing in" } as const
      )[location.pathname as "/demo/setup"];
    if (then) void play(then, true);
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
      {/* (Another width is another slip: one that grew would move under a finger.) */}
      <div
        className="demo-slip"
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
