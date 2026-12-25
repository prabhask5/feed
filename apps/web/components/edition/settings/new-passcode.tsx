"use client";

// Changing the passcode (spec 05), on the squares that Feed is opened with.
import { useEffect, useState } from "react";
import type { SetupState } from "@feed/shared/api";
import { call } from "@/lib/client/api";
import { countFailure, readLock, updateLock, waiting } from "@/lib/client/lock";
import { asOwner } from "@/lib/client/owner";
import { checkVerifier, makeVerifier, warm } from "@/lib/client/verifier";
import { Choosing, type Refusal } from "../choosing";
import { waitWords } from "../pad";
import type { PageProps } from "./pages";

const NOT_THAT = "Not that one.";

export function NewPasscode({ onLeave, onSay }: PageProps) {
  const [lock] = useState(readLock);
  useEffect(warm, []);

  /** The device knows the passcode as the lock does, and counts the wrong ones as the lock does. */
  const isNow = async (passcode: string): Promise<string | undefined> => {
    const left = waiting();
    if (left > 0) return `Too many tries. Again in ${waitWords(left)}.`;
    // Without a passcode of its own to compare with, the server says it at the end.
    if (!lock || lock.stale || (await checkVerifier(passcode, lock.verifier))) {
      updateLock({ fails: 0, until: 0 });
      return undefined;
    }
    const ms = countFailure();
    return ms > 0 ? `Too many tries. Again in ${waitWords(ms)}.` : NOT_THAT;
  };
  const change = async (passcode: string, current: string): Promise<Refusal | undefined> => {
    const answer = await asOwner("/auth/passcode/change", {
      method: "POST",
      body: { current, passcode, confirm: passcode },
    });
    if (!answer) return { said: "Your server cannot be reached.", ask: "again" };
    if (!answer.ok) {
      const { error } = (await answer.json().catch(() => ({}))) as {
        error?: { code: string; message: string };
      };
      return error?.code === "unauthorized"
        ? { said: NOT_THAT, ask: "now" }
        : { said: error?.message ?? "It could not be changed.", ask: "fresh" };
    }
    // The device's own lock is of the new passcode from now, and draws itself for it.
    const fresh = await call<SetupState>("/setup/state");
    updateLock({
      verifier: await makeVerifier(passcode),
      shape: { kind: "digits", length: passcode.length },
      version: fresh.ok ? fresh.data.passcode_version : (readLock()?.version ?? 0) + 1,
      stale: false,
    });
    onLeave();
    onSay("The passcode is changed.");
    return undefined;
  };

  return (
    <Choosing
      first="now"
      shape={lock?.shape}
      on
      words={{
        now: ["Your passcode now", ""],
        fresh: ["A new one", "Six figures, or more"],
        again: ["Once more", "So that it is the one you meant"],
      }}
      onNow={isNow}
      onChosen={change}
    />
  );
}
