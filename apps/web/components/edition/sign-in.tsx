"use client";

// Signing in (spec 05): the passcode, checked by the server. One of the few screens that may wait
// on the network. The page then opens out of the squares, on the next page.
import { useEffect, useRef, useState } from "react";
import type { Session, SetupState } from "@feed/shared/api";
import { call, thisDevice } from "@/lib/client/api";
import { base } from "@/lib/client/demo";
import { readLock, stampSeen, writeLock } from "@/lib/client/lock";
import { makeVerifier } from "@/lib/client/verifier";
import { leaveFrom } from "@/lib/edition/arrive";
import { todayHere } from "@/lib/edition/today";
import { Pad, type PadHands, waitWords, YOUR_PASSCODE } from "./pad";

/** Where to go once signed in: a path of this app, never another site. */
function destination(): string {
  const next = new URLSearchParams(location.search).get("next") ?? (base() || "/");
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export function SignIn() {
  const [today, setToday] = useState<string>();
  const [setup, setSetup] = useState<SetupState>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(YOUR_PASSCODE);
  const [wait, setWait] = useState(0);
  const pad = useRef<PadHands>(null);

  useEffect(() => {
    setToday(todayHere());
    void call<SetupState>("/setup/state").then((answer) => {
      if (!answer.ok) return setSaid(answer.message);
      if (answer.data.stage !== "complete") return location.replace("/setup");
      setSetup(answer.data);
    });
  }, []);
  useEffect(() => {
    if (wait <= 0) return;
    setSaid(`Too many tries. Again in ${waitWords(wait)}.`);
    const timer = setTimeout(() => {
      setWait(0);
      setSaid(YOUR_PASSCODE);
    }, wait);
    return () => clearTimeout(timer);
  }, [wait]);

  const submit = async (passcode: string) => {
    if (busy || wait > 0) return;
    setBusy(true);
    const answer = await call<Session>("/auth/passcode", { passcode, device: thisDevice() });
    if (!answer.ok) {
      await pad.current?.wrong();
      setBusy(false);
      if (answer.code === "locked" || answer.code === "rate_limited")
        return setWait((answer.retryAfter ?? 30) * 1000);
      return setSaid(answer.code === "unauthorized" ? "Not that one." : answer.message);
    }
    // The device keeps its own way of checking the passcode, for the lock of the app.
    writeLock({
      // Off until the owner switches it on; what they chose comes with their settings.
      after: null,
      ...readLock(),
      verifier: await makeVerifier(passcode),
      shape:
        /^\d+$/.test(passcode) && passcode.length <= 12
          ? { kind: "digits", length: passcode.length }
          : { kind: "phrase", length: null },
      version: setup?.passcode_version ?? 0,
      stale: false,
      fails: 0,
      until: 0,
    });
    stampSeen();
    if (pad.current) leaveFrom(await pad.current.right());
    location.replace(destination());
  };

  return (
    <Pad
      start
      today={today}
      hands={pad}
      shape={setup?.passcode ?? { kind: "digits", length: 6 }}
      said={said}
      resting={busy}
      closed={wait > 0 || !setup}
      onDone={(passcode) => void submit(passcode)}
    />
  );
}
