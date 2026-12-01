"use client";

// The lock of the app (spec 05). What the journal's pages draw is behind it: while the app
// is locked none of it is in the page at all, and what is there is the cover and the pad.
//
// The rule is the device's own (lib/client/lock.ts) and is first applied by a script before
// the page is painted, which puts the cover on; this component then takes what is behind it
// out of the page, before anything there has read a thought.
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import type { SetupState } from "@feed/shared/api";
import { call } from "@/lib/client/api";
import { isLocked, readLock, stampSeen, updateLock } from "@/lib/client/lock";

// The pad is drawn with the art toolkit, which a page that is open has no use for: it is
// fetched (from the device, once the app is installed) only when there is a lock to show.
const LockScreen = lazy(() => import("./lock-screen").then((m) => ({ default: m.LockScreen })));

const root = () => document.documentElement;

export function LockGate({ children }: { children: ReactNode }) {
  // The server's page is the open one: whether this device is locked is known only here.
  const [locked, setLocked] = useState(false);

  useLayoutEffect(() => {
    const lock = () => {
      if (!isLocked()) return false;
      root().dataset.lock = "locked";
      setLocked(true);
      return true;
    };
    if (!lock()) stampSeen();

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        // Out of sight, the cover goes on at once: it is what the app switcher shows.
        if (!root().dataset.lock) stampSeen();
        if (readLock()) root().dataset.cover = "";
      } else {
        if (!root().dataset.lock && !lock()) stampSeen();
        delete root().dataset.cover;
      }
    };
    // While it is on screen and open, the app keeps saying so: a page that is closed
    // without a word was still seen a moment ago.
    const beat = setInterval(() => {
      if (document.visibilityState === "visible" && !root().dataset.lock) stampSeen();
    }, 15_000);
    // A page that is closed was on screen until now.
    const onHide = () => {
      if (!root().dataset.lock) stampSeen();
    };
    document.addEventListener("visibilitychange", onVisibility);
    addEventListener("pagehide", onHide);
    return () => {
      clearInterval(beat);
      document.removeEventListener("visibilitychange", onVisibility);
      removeEventListener("pagehide", onHide);
    };
  }, []);

  // Open and online, the device asks whether the passcode it knows is still the passcode.
  useEffect(() => {
    if (locked) return;
    const state = readLock();
    if (!state || state.stale || !navigator.onLine) return;
    void call<SetupState>("/setup/state").then((answer) => {
      if (answer.ok && answer.data.passcode && answer.data.passcode_version !== state.version) {
        updateLock({ stale: true, shape: answer.data.passcode });
      }
    });
  }, [locked]);

  const open = useCallback(() => {
    stampSeen();
    delete root().dataset.lock;
    setLocked(false);
  }, []);

  return (
    <>
      <div className="cover sketchbook">
        <div className="book stock stock-page">
          <Suspense>{locked && <LockScreen onOpen={open} />}</Suspense>
        </div>
      </div>
      {!locked && <div className="behind-lock">{children}</div>}
    </>
  );
}
