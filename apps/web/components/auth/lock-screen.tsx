"use client";

// The lock screen: the passcode, checked on the device against its own verifier, so that it
// opens with no network and never waits on one. A passkey (Face ID, Touch ID) opens it too.
import { useEffect, useRef, useState } from "react";
import type { Session } from "@feed/shared/api";
import { Doodle } from "@/components/paper/ink";
import { call, thisDevice } from "@/lib/client/api";
import { countFailure, readLock, updateLock, waiting } from "@/lib/client/lock";
import { checkPasskey, createPasskey, passkeyAvailable } from "@/lib/client/passkey";
import { checkVerifier, makeVerifier, warm } from "@/lib/client/verifier";
import { LOOK } from "@/lib/look";
import { PasscodePad } from "./passcode-pad";

function waitWords(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return seconds >= 120 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`;
}

export function LockScreen({ onOpen }: { onOpen: () => void }) {
  const [state] = useState(readLock);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [said, setSaid] = useState("");
  const [wait, setWait] = useState(0);
  const [offer, setOffer] = useState(false);
  const phrase = useRef<HTMLInputElement>(null);

  useEffect(() => {
    warm();
    const left = waiting();
    if (left > 0) {
      setWait(left);
      setSaid(`Too many attempts. Try again in ${waitWords(left)}.`);
    }
  }, []);
  // The wait is said once and ends by itself. Nothing ticks.
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => {
      setWait(0);
      setSaid("");
    }, wait);
    return () => clearTimeout(timer);
  }, [wait]);

  const refuse = (message: string) => {
    const ms = countFailure();
    setBusy(false);
    setAttempt((n) => n + 1);
    if (phrase.current) phrase.current.value = "";
    if (ms > 0) {
      setWait(ms);
      setSaid(`Too many attempts. Try again in ${waitWords(ms)}.`);
    } else setSaid(message);
  };

  /** Opened with the passcode: offer the passkey once, on a device that can have one. */
  const opened = async () => {
    const now = updateLock({ fails: 0, until: 0 });
    if (now && !now.passkey && !now.asked && (await passkeyAvailable())) return setOffer(true);
    onOpen();
  };

  const submit = async (passcode: string) => {
    if (!state || busy || wait > 0) return;
    setBusy(true);
    setSaid("");
    if (!state.stale) {
      if (await checkVerifier(passcode, state.verifier)) return opened();
      return refuse("That passcode didn't work. Try again.");
    }
    // The passcode was changed on another device: this once the server is asked, and the
    // device learns the new one from the answer.
    const answer = await call<Session>("/auth/passcode", { passcode, device: thisDevice() });
    if (!answer.ok) {
      if (answer.code === "offline") {
        setBusy(false);
        setAttempt((n) => n + 1);
        return setSaid(
          "The passcode was changed. Feed needs the network once, to learn the new one.",
        );
      }
      return refuse(
        answer.code === "unauthorized" ? "That passcode didn't work. Try again." : answer.message,
      );
    }
    const fresh = await call<{ passcode_version: number }>("/setup/state");
    updateLock({
      verifier: await makeVerifier(passcode),
      stale: false,
      version: fresh.ok ? fresh.data.passcode_version : state.version,
    });
    return opened();
  };

  const withPasskey = async () => {
    if (!state?.passkey || busy) return;
    setBusy(true);
    const ok = await checkPasskey(state.passkey);
    setBusy(false);
    if (ok) {
      updateLock({ fails: 0, until: 0 });
      onOpen();
    }
  };

  if (!state) return null;
  if (offer) {
    const answer = async (yes: boolean) => {
      updateLock({ asked: true, passkey: yes ? await createPasskey() : null });
      onOpen();
    };
    return (
      <div className="lock">
        <h1 className="lock-title">Feed</h1>
        <p className="lock-hint">open with Face ID or Touch ID next time?</p>
        <p className="lock-offer">
          <button type="button" className="stamp-button" onClick={() => void answer(true)}>
            Yes
          </button>
          <button type="button" className="stamp-button" onClick={() => void answer(false)}>
            No
          </button>
        </p>
      </div>
    );
  }

  const words = busy ? "" : said;
  const message = (
    <p key={words} className="lock-said" role="alert">
      {words}
    </p>
  );
  const passkey = state.passkey && (
    <button
      type="button"
      className="passkey"
      aria-label="Open with Face ID or Touch ID"
      onClick={() => void withPasskey()}
    >
      <Doodle name="key" seed={21} tool={LOOK.tool} size={34} />
    </button>
  );

  if (state.shape.kind === "phrase") {
    return (
      <form
        className="lock"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(phrase.current?.value ?? "");
        }}
      >
        <h1 className="lock-title">Feed</h1>
        <label className="lock-hint" htmlFor="passcode">
          your passcode
        </label>
        <input
          id="passcode"
          ref={phrase}
          className="line-field"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
        />
        {message}
        <p className="lock-offer">
          <button type="submit" className="stamp-button" disabled={busy || wait > 0}>
            Open
          </button>
          {passkey}
        </p>
      </form>
    );
  }
  return (
    <PasscodePad
      length={state.shape.length ?? 6}
      busy={busy}
      waiting={wait > 0}
      attempt={attempt}
      onDone={(passcode) => void submit(passcode)}
      spare={passkey}
    >
      {message}
    </PasscodePad>
  );
}
