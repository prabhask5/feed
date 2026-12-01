"use client";

// Signing in: the passcode, checked by the server. One of the few screens that may wait on
// the network, and it says so.
import { useEffect, useRef, useState } from "react";
import type { Session, SetupState } from "@feed/shared/api";
import { call, thisDevice } from "@/lib/client/api";
import { DEFAULT_AFTER_S, readLock, stampSeen, writeLock } from "@/lib/client/lock";
import { makeVerifier } from "@/lib/client/verifier";
import { PasscodePad } from "./passcode-pad";

/** Where to go once signed in: a path of this app, never another site. */
function destination(): string {
  const next = new URLSearchParams(location.search).get("next") ?? "/";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export function SignIn() {
  const [shape, setShape] = useState<SetupState["passcode"]>();
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [said, setSaid] = useState("");
  const [wait, setWait] = useState(0);
  const phrase = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void call<SetupState>("/setup/state").then((answer) => {
      if (!answer.ok) return setSaid(answer.message);
      if (answer.data.stage !== "complete") return location.replace("/setup");
      setShape(answer.data.passcode);
      setVersion(answer.data.passcode_version);
    });
  }, []);

  // Locked, the screen says for how long once, and wakes when the wait is over. Nothing ticks.
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => {
      setWait(0);
      setSaid("");
    }, wait * 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const submit = async (passcode: string) => {
    if (busy || wait > 0) return;
    setBusy(true);
    setSaid("");
    const answer = await call<Session>("/auth/passcode", { passcode, device: thisDevice() });
    if (answer.ok) {
      // The device keeps its own way of checking the passcode, for the lock of the app.
      const before = readLock();
      writeLock({
        after: DEFAULT_AFTER_S,
        passkey: null,
        asked: false,
        ...before,
        verifier: await makeVerifier(passcode),
        shape: shapeOf(passcode),
        version,
        stale: false,
        fails: 0,
        until: 0,
      });
      stampSeen();
      return location.replace(destination());
    }
    setBusy(false);
    setAttempt((n) => n + 1);
    if (answer.code === "locked" || answer.code === "rate_limited") {
      const seconds = answer.retryAfter ?? 30;
      setWait(seconds);
      setSaid(`Too many attempts. Try again in ${waitWords(seconds)}.`);
    } else setSaid(answer.message);
    if (phrase.current) phrase.current.value = "";
  };

  // A new line for each thing said: words that change in place would move.
  const words = busy ? "checking…" : said;
  const message = (
    <p key={words} className="lock-said" role="alert">
      {words}
    </p>
  );

  if (shape?.kind === "phrase") {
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
        <button type="submit" className="stamp-button" disabled={busy || wait > 0}>
          Open
        </button>
      </form>
    );
  }
  return (
    <PasscodePad
      length={shape?.length ?? 6}
      busy={busy || !shape}
      waiting={wait > 0}
      attempt={attempt}
      onDone={(passcode) => void submit(passcode)}
    >
      {message}
    </PasscodePad>
  );
}

function waitWords(seconds: number): string {
  if (seconds >= 120) return `${Math.ceil(seconds / 60)} minutes`;
  return seconds === 1 ? "a second" : `${seconds} seconds`;
}

/** Digits, and how many, or a phrase: the server's rule for how the pad draws itself. */
function shapeOf(passcode: string): { kind: "digits" | "phrase"; length: number | null } {
  return /^\d+$/.test(passcode) && passcode.length <= 12
    ? { kind: "digits", length: passcode.length }
    : { kind: "phrase", length: null };
}
