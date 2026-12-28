"use client";

// Changing the passcode (spec 05), on the squares that Feed is opened with.
import { useEffect, useState } from "react";
import { countFailure, readLock, updateLock, waiting } from "@/lib/client/lock";
import { checkVerifier, makeVerifier, warm } from "@/lib/client/verifier";
import { Choosing, type NotNow, type Refusal } from "../choosing";
import { NOT_THAT } from "../pad";
import { changePasscode } from "../renewing";
import type { PageProps } from "./pages";

export function NewPasscode({ onLeave, onSay }: PageProps) {
  const [lock] = useState(readLock);
  const [old, setOld] = useState<string>();
  useEffect(warm, []);

  /** The device knows the passcode as the lock does, and counts the wrong ones as the lock does. */
  const isNow = async (passcode: string): Promise<NotNow | undefined> => {
    const left = waiting();
    if (left > 0) return { until: Date.now() + left };
    // Without a passcode of its own to compare with, the server says it at the end.
    if (!lock || lock.stale || (await checkVerifier(passcode, lock.verifier))) {
      updateLock({ fails: 0, until: 0 });
      return undefined;
    }
    const ms = countFailure();
    return ms > 0 ? { until: Date.now() + ms } : { said: NOT_THAT };
  };
  const change = async (passcode: string, current: string): Promise<Refusal | undefined> => {
    const changed = await changePasscode(current, passcode);
    if ("said" in changed) {
      if (changed.code === "unauthorized") {
        setOld(undefined);
        return { said: NOT_THAT, ask: old === undefined ? "now" : "fresh" };
      }
      return { said: changed.said, ask: changed.code === "offline" ? "again" : "fresh" };
    }
    // The device's own lock is of the new passcode from now, and draws itself for it.
    updateLock({
      verifier: await makeVerifier(passcode),
      shape: { kind: "digits", length: passcode.length },
      version: changed.version || (readLock()?.version ?? 0) + 1,
      stale: false,
    });
    onLeave();
    onSay("The passcode is changed.");
    return undefined;
  };

  // One from before passcodes were digits only is written into a line, once more.
  if (lock?.shape.kind === "phrase" && old === undefined)
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setOld(new FormData(event.currentTarget).get("now") as string);
        }}
      >
        <label className="field">
          Your passcode now
          <input
            name="now"
            type="password"
            autoComplete="current-password"
            enterKeyHint="next"
            autoFocus
            required
          />
        </label>
      </form>
    );
  return (
    <Choosing
      first={old === undefined ? "now" : "fresh"}
      now={lock?.shape.length ?? undefined}
      on
      words={{
        now: ["Your passcode now", ""],
        fresh: ["A new one", "Six digits, or more"],
        again: ["Once more", "So that it is the one you meant"],
      }}
      onNow={isNow}
      onChosen={(passcode, now) => change(passcode, old ?? now)}
    />
  );
}
