"use client";

// The passcode and the lock (spec 05): changing it, how soon it is asked for, and Face ID.
import { type FormEvent, useEffect, useState } from "react";
import type { SetupState } from "@feed/shared/api";
import { call } from "@/lib/client/api";
import { readLock, updateLock } from "@/lib/client/lock";
import { asOwner } from "@/lib/client/owner";
import { createPasskey, passkeyAvailable } from "@/lib/client/passkey";
import { makeVerifier } from "@/lib/client/verifier";
import { Key } from "../parts";
import { Switch, useSettings } from "../rows";
import { Passcode } from "../setup";

const AFTER: [string, string][] = [
  ["0", "At once"],
  ["60", "A minute"],
  ["300", "Five minutes"],
  ["3600", "An hour"],
  ["never", "Never"],
];

export function Passcodes() {
  const [settings, change] = useSettings();
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const [face, setFace] = useState<boolean>();
  useEffect(() => {
    void passkeyAvailable().then((can) => can && setFace(Boolean(readLock()?.passkey)));
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const { current = "", passcode = "" } = Object.fromEntries(new FormData(form)) as Record<
      string,
      string
    >;
    setBusy(true);
    setSaid("");
    const answer = await asOwner("/auth/passcode/change", {
      method: "POST",
      body: { current, passcode, confirm: passcode },
    });
    setBusy(false);
    if (!answer) return setSaid("Your server cannot be reached. The passcode is as it was.");
    if (!answer.ok) {
      const { error } = (await answer.json().catch(() => ({}))) as {
        error?: { code: string; message: string };
      };
      return setSaid(
        error?.code === "unauthorized"
          ? "That is not the passcode now."
          : (error?.message ?? "The passcode could not be changed."),
      );
    }
    // The device's own lock is of the new passcode from now, and draws itself for it.
    const fresh = await call<SetupState>("/setup/state");
    updateLock({
      verifier: await makeVerifier(passcode),
      shape:
        /^\d+$/.test(passcode) && passcode.length <= 12
          ? { kind: "digits", length: passcode.length }
          : { kind: "phrase", length: null },
      version: fresh.ok ? fresh.data.passcode_version : (readLock()?.version ?? 0) + 1,
      stale: false,
    });
    form.reset();
    setSaid("Changed. Your other devices will ask for the new one.");
  };

  return (
    <>
      <label className="row">
        <span>
          Ask for it after
          <small>How long Feed may be out of sight</small>
        </span>
        <select
          aria-label="Ask for it after"
          disabled={!settings}
          value={settings?.lock_after_s === null ? "never" : String(settings?.lock_after_s ?? 300)}
          onChange={(event) => {
            const lock_after_s = event.target.value === "never" ? null : Number(event.target.value);
            updateLock({ after: lock_after_s });
            void change({ lock_after_s });
          }}
        >
          {AFTER.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {face !== undefined && (
        <Switch
          name="Face ID"
          about="Or Touch ID. Only on this device."
          on={face}
          onSwitch={(on) => {
            if (!on) {
              updateLock({ passkey: null });
              return setFace(false);
            }
            void createPasskey().then((passkey) => {
              updateLock({ passkey, asked: true });
              setFace(passkey !== null);
            });
          }}
        />
      )}
      <form onSubmit={(event) => void submit(event)}>
        <h3>Change it</h3>
        <Passcode name="current" label="The passcode now" />
        <Passcode name="passcode" label="A new one" fresh />
        <p className="note" role="status">
          {said}
        </p>
        <Key main type="submit" disabled={busy}>
          Change it
        </Key>
      </form>
      <p className="say">
        The lock keeps your thoughts from other eyes on this device. It is not encryption. Five
        wrong tries cost thirty seconds, and each one after that twice as long, up to an hour.
      </p>
    </>
  );
}
