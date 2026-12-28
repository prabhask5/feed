"use client";

// The lock of the app (spec 05): the passcode, checked on the device against its own verifier, so
// that it opens with no network and never waits on one; or a passkey, which the browser asks for.
import { useEffect, useRef, useState } from "react";
import type { Session, SetupState } from "@feed/shared/api";
import { call, thisDevice } from "@/lib/client/api";
import { countFailure, readLock, updateLock } from "@/lib/client/lock";
import { hasPasskey } from "@/lib/client/passkey";
import { checkVerifier, makeVerifier, warm } from "@/lib/client/verifier";
import { NOT_THAT, Pad, type PadHands } from "./pad";
import { Renewing } from "./renewing";

export function Lock({ today, onOpen }: { today: string; onOpen: (from: Element) => void }) {
  const [state] = useState(readLock);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [until, setUntil] = useState(state?.until);
  const [old, setOld] = useState<string>();
  const pad = useRef<PadHands>(null);
  useEffect(warm, []);

  const refuse = async (message: string, counted = true) => {
    const ms = counted ? countFailure() : 0;
    await pad.current?.wrong();
    setBusy(false);
    if (ms > 0) setUntil(Date.now() + ms);
    else setSaid(message);
  };
  const opened = async () => {
    updateLock({ fails: 0, until: 0 });
    if (pad.current) onOpen(await pad.current.right());
  };
  const submit = async (passcode: string) => {
    if (!state || busy) return;
    setBusy(true);
    setSaid("");
    // From before passcodes were digits only: with signal, one is chosen now.
    const isOld = state.shape.kind === "phrase" && navigator.onLine;
    if (!state.stale) {
      if (!(await checkVerifier(passcode, state.verifier))) return refuse(NOT_THAT);
      return isOld ? setOld(passcode) : opened();
    }
    // The passcode was changed on another device: this once the server is asked, and the
    // device learns the new one from the answer.
    const answer = await call<Session>("/auth/passcode", { passcode, device: thisDevice() });
    if (!answer.ok) {
      if (answer.code === "offline")
        return refuse("The passcode was changed. It needs signal once.", false);
      return refuse(answer.code === "unauthorized" ? NOT_THAT : answer.message);
    }
    if (isOld) return setOld(passcode);
    const fresh = await call<SetupState>("/setup/state");
    updateLock({
      verifier: await makeVerifier(passcode),
      stale: false,
      version: fresh.ok ? fresh.data.passcode_version : state.version,
    });
    return opened();
  };
  const withPasskey = async () => {
    setBusy(true);
    setSaid("");
    if (await hasPasskey(state?.passkeys ?? [])) return opened();
    setBusy(false);
  };

  if (old !== undefined)
    return (
      <Renewing
        today={today}
        old={old}
        onChosen={async (passcode, version) => {
          updateLock({
            verifier: await makeVerifier(passcode),
            shape: { kind: "digits", length: passcode.length },
            stale: false,
            version,
            fails: 0,
            until: 0,
          });
          onOpen(document.querySelector(".renewing-sheet .slots") as Element);
        }}
      />
    );
  return (
    <Pad
      today={today}
      hands={pad}
      shape={state?.shape ?? { kind: "digits", length: 6 }}
      said={said}
      until={until}
      onWaited={() => setUntil(undefined)}
      resting={busy}
      onDone={(passcode) => void submit(passcode)}
      onPasskey={state?.passkeys?.length ? () => void withPasskey() : undefined}
    />
  );
}
