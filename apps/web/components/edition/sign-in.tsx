"use client";

// Signing in (spec 05): the passcode or a passkey, checked by the server. One of the few screens that
// may wait on the network. The page then opens out of the squares, on the next page.
import { useEffect, useRef, useState } from "react";
import { moveAway } from "@feed/press";
import type { Session, SetupState } from "@feed/shared/api";
import { call, thisDevice } from "@/lib/client/api";
import { base } from "@/lib/client/demo";
import { readLock, stampSeen, writeLock } from "@/lib/client/lock";
import { signWithPasskey } from "@/lib/client/passkey";
import { tellLeft } from "@/lib/client/sign-out";
import { makeVerifier } from "@/lib/client/verifier";
import { leaveFrom } from "@/lib/edition/arrive";
import { todayHere } from "@/lib/edition/today";
import { Renewing } from "./renewing";
import { NOT_THAT, Pad, type PadHands } from "./pad";

const AWAY = "Your server isn’t answering.";

/** Where to go once signed in: a path of this app, never another site. */
function destination(): string {
  const next = new URLSearchParams(location.search).get("next") ?? (base() || "/");
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

/** A server that did not answer is asked again after this. */
const AGAIN_MS = 5000;

export function SignIn() {
  const [today, setToday] = useState<string>();
  const [setup, setSetup] = useState<SetupState>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [until, setUntil] = useState<number>();
  /** What let its owner in once more, and is not a passcode any longer. */
  const [old, setOld] = useState<string>();
  const pad = useRef<PadHands>(null);

  useEffect(() => {
    setToday(todayHere());
    let later: ReturnType<typeof setTimeout> | undefined;
    const begin = async () => {
      clearTimeout(later);
      // One that signed out with no signal says so first.
      await tellLeft();
      const answer = await call<SetupState>("/setup/state");
      if (!answer.ok) {
        // (Asked again by itself as well: a browser does not always say that there is signal again.)
        later = setTimeout(again, AGAIN_MS);
        return setSaid(navigator.onLine ? AWAY : "There is no signal to sign in with.");
      }
      if (answer.data.stage !== "complete") return location.replace("/setup");
      setSaid("");
      setSetup(answer.data);
    };
    const again = () => void begin();
    again();
    addEventListener("online", again);
    return () => {
      clearTimeout(later);
      removeEventListener("online", again);
    };
  }, []);

  /** The device keeps its own way of checking the passcode, for the lock of the app. */
  const keep = async (passcode: string | undefined, version = setup?.passcode_version ?? 0) => {
    writeLock({
      // Off until the owner switches it on; what they chose comes with their settings.
      after: null,
      ...readLock(),
      // Signed in with a passkey, the device has not seen the passcode: it asks the server the first time.
      verifier: passcode === undefined ? "" : await makeVerifier(passcode),
      shape:
        passcode === undefined
          ? (setup?.passcode ?? { kind: "digits", length: 6 })
          : { kind: "digits", length: passcode.length },
      version,
      stale: passcode === undefined,
      fails: 0,
      until: 0,
      passkeys: setup?.passkeys,
    });
    stampSeen();
  };
  const enter = async () => {
    if (pad.current) {
      leaveFrom(await pad.current.right());
      // The next page is plain paper before it opens, and so this one ends as that.
      const sheet = document.querySelector<HTMLElement>(".lock-sheet");
      await Promise.all(
        [...(sheet?.children ?? [])].map((each) =>
          moveAway(each as HTMLElement, [{ opacity: 1 }, { opacity: 0 }], 140),
        ),
      );
    }
    location.replace(destination());
  };
  const submit = async (passcode: string) => {
    if (busy) return;
    setBusy(true);
    setSaid("");
    await tellLeft();
    const answer = await call<Session>("/auth/passcode", { passcode, device: thisDevice() });
    if (!answer.ok) {
      await pad.current?.wrong();
      setBusy(false);
      if (answer.code === "locked" || answer.code === "rate_limited")
        return setUntil(Date.now() + (answer.retryAfter ?? 30) * 1000);
      return setSaid(
        answer.code === "unauthorized"
          ? NOT_THAT
          : answer.code === "offline"
            ? AWAY
            : answer.message,
      );
    }
    if (setup?.passcode?.kind === "phrase") return setOld(passcode);
    await keep(passcode);
    return enter();
  };
  const withPasskey = async () => {
    setBusy(true);
    setSaid("");
    const asked = await call<Record<string, unknown>>("/auth/passkey/options", {});
    await tellLeft();
    const response = asked.ok ? await signWithPasskey(asked.data) : undefined;
    const answer = response
      ? await call<Session>("/auth/passkey", { response, device: thisDevice() })
      : undefined;
    if (!answer?.ok) {
      setBusy(false);
      // (Nothing is said to whoever closed the browser's window.)
      return setSaid(!asked.ok ? asked.message : answer ? answer.message : "");
    }
    await keep(undefined);
    return enter();
  };

  if (old !== undefined)
    return (
      <Renewing
        today={today}
        old={old}
        onChosen={async (passcode, version) => {
          await keep(passcode, version);
          leaveFrom("fresh");
          location.replace(destination());
        }}
      />
    );
  return (
    <Pad
      start
      today={today}
      hands={pad}
      shape={setup?.passcode ?? { kind: "digits", length: 6 }}
      said={said}
      until={until}
      onWaited={() => setUntil(undefined)}
      resting={busy}
      closed={!setup}
      onDone={(passcode) => void submit(passcode)}
      onPasskey={setup?.passkeys.length ? () => void withPasskey() : undefined}
    />
  );
}
