"use client";

// The lock of the app (spec 05): the passcode, checked on the device against its own verifier, so
// that it opens with no network and never waits on one. Face ID or Touch ID opens it too.
import { useEffect, useRef, useState } from "react";
import type { Session, SetupState } from "@feed/shared/api";
import { call, thisDevice } from "@/lib/client/api";
import { countFailure, readLock, updateLock, waiting } from "@/lib/client/lock";
import { checkPasskey } from "@/lib/client/passkey";
import { checkVerifier, makeVerifier, warm } from "@/lib/client/verifier";
import { Pad, type PadHands, waitWords, YOUR_PASSCODE } from "./pad";

const NOT_THAT = "Not that one.";
const tooMany = (ms: number) => `Too many tries. Again in ${waitWords(ms)}.`;

export function Lock({ today, onOpen }: { today: string; onOpen: (from: Element) => void }) {
  const [state] = useState(readLock);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(YOUR_PASSCODE);
  const [wait, setWait] = useState(waiting);
  const pad = useRef<PadHands>(null);
  useEffect(warm, []);
  // The wait is said once and ends by itself. Nothing ticks.
  useEffect(() => {
    if (wait <= 0) return;
    setSaid(tooMany(wait));
    const timer = setTimeout(() => {
      setWait(0);
      setSaid(YOUR_PASSCODE);
    }, wait);
    return () => clearTimeout(timer);
  }, [wait]);

  const refuse = async (message: string, counted = true) => {
    const ms = counted ? countFailure() : 0;
    await pad.current?.wrong();
    setBusy(false);
    if (ms > 0) setWait(ms);
    else setSaid(message);
  };
  const opened = async () => {
    updateLock({ fails: 0, until: 0 });
    if (pad.current) onOpen(await pad.current.right());
  };
  const submit = async (passcode: string) => {
    if (!state || busy || wait > 0) return;
    setBusy(true);
    if (!state.stale)
      return (await checkVerifier(passcode, state.verifier)) ? opened() : refuse(NOT_THAT);
    // The passcode was changed on another device: this once the server is asked, and the
    // device learns the new one from the answer.
    const answer = await call<Session>("/auth/passcode", { passcode, device: thisDevice() });
    if (!answer.ok) {
      if (answer.code === "offline")
        return refuse("The passcode was changed. It needs signal once.", false);
      return refuse(answer.code === "unauthorized" ? NOT_THAT : answer.message);
    }
    const fresh = await call<SetupState>("/setup/state");
    updateLock({
      verifier: await makeVerifier(passcode),
      stale: false,
      version: fresh.ok ? fresh.data.passcode_version : state.version,
    });
    return opened();
  };
  const face = async () => {
    if (!state?.passkey || busy) return;
    if (await checkPasskey(state.passkey)) await opened();
  };

  return (
    <Pad
      today={today}
      hands={pad}
      shape={state?.shape ?? { kind: "digits", length: 6 }}
      said={said}
      resting={busy}
      closed={wait > 0}
      onDone={(passcode) => void submit(passcode)}
      spare={
        state?.passkey
          ? { name: "Face ID", label: "Open with Face ID or Touch ID", press: () => void face() }
          : undefined
      }
    />
  );
}
