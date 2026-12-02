"use client";

// Settings, the part about this device and the passcode (specs 01, 03 and 05): the theme,
// how soon the app locks, changing the passcode, and the devices that are signed in. The
// theme and the lock's timeout are settings of the journal, so a choice made here is every
// device's; each device adopts them when Settings is opened.
import { useEffect, useState } from "react";
import type { Device, SetupState } from "@feed/shared/api";
import type { Settings } from "@feed/local";
import { call } from "@/lib/client/api";
import { journal, kick, signOutDevice } from "@/lib/client/journal";
import { readLock, updateLock } from "@/lib/client/lock";
import { asOwner } from "@/lib/client/owner";
import { applyTheme, type Theme } from "@/lib/client/theme";
import { makeVerifier } from "@/lib/client/verifier";

const THEMES: [Theme, string][] = [
  ["system", "as the system"],
  ["day", "day"],
  ["night", "night"],
];
const AFTER: [number | null, string][] = [
  [0, "at once"],
  [60, "a minute"],
  [300, "5 minutes"],
  [3600, "an hour"],
  [null, "never"],
];
const seen = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export function Security() {
  const [theme, setTheme] = useState<Theme>();
  const [after, setAfter] = useState<number | null>();
  const [devices, setDevices] = useState<Device[]>();
  const [asking, setAsking] = useState(false);
  const [fields, setFields] = useState({ current: "", passcode: "", confirm: "" });
  const [said, setSaid] = useState({ passcode: "", devices: "" });
  const [busy, setBusy] = useState(false);

  const list = async () => {
    const answer = await asOwner("/devices");
    if (answer?.ok) setDevices(((await answer.json()) as { devices: Device[] }).devices);
    else
      setSaid((now) => ({
        ...now,
        devices: "The devices are known to the server, which cannot be reached just now.",
      }));
  };
  useEffect(() => {
    let wanted = true;
    void journal()
      .then((store) => store.settings())
      .then((settings) => {
        if (!wanted) return;
        // What was chosen, here or on another device, is this device's from now.
        setTheme(settings.theme as Theme);
        applyTheme(settings.theme as Theme);
        setAfter(settings.lock_after_s);
        updateLock({ after: settings.lock_after_s });
      });
    void list();
    return () => {
      wanted = false;
    };
  }, []);
  const save = async (changes: Partial<Settings>) => {
    await (await journal()).setSettings(changes);
    kick();
  };

  const change = async () => {
    setBusy(true);
    setSaid((now) => ({ ...now, passcode: "" }));
    const answer = await asOwner("/auth/passcode/change", { method: "POST", body: fields });
    setBusy(false);
    if (!answer)
      return setSaid((now) => ({
        ...now,
        passcode: "The server cannot be reached. The passcode is as it was.",
      }));
    if (!answer.ok) {
      const { error } = (await answer.json().catch(() => ({ error: undefined }))) as {
        error?: { code: string; message: string };
      };
      return setSaid((now) => ({
        ...now,
        passcode:
          error?.code === "unauthorized"
            ? "That is not the passcode now."
            : (error?.message ?? "The passcode could not be changed."),
      }));
    }
    // The device's own lock is of the new passcode from now, and draws itself for it.
    const fresh = await call<SetupState>("/setup/state");
    const now = readLock();
    updateLock({
      verifier: await makeVerifier(fields.passcode),
      shape:
        /^\d+$/.test(fields.passcode) && fields.passcode.length <= 12
          ? { kind: "digits", length: fields.passcode.length }
          : { kind: "phrase", length: null },
      version: fresh.ok ? fresh.data.passcode_version : (now?.version ?? 0) + 1,
      stale: false,
    });
    setFields({ current: "", passcode: "", confirm: "" });
    setSaid((before) => ({
      ...before,
      passcode: "The passcode is changed. Your other devices will ask for the new one.",
    }));
  };
  const signOut = async (device: Device) => {
    const answer = await asOwner(`/devices/${device.id}`, { method: "DELETE" });
    if (answer?.ok) return void list();
    const { error } = ((await answer?.json().catch(() => undefined)) ?? {}) as {
      error?: { message: string };
    };
    setSaid((now) => ({
      ...now,
      devices: error?.message ?? "That device could not be signed out.",
    }));
  };
  const everywhere = async () => {
    setBusy(true);
    const answer = await asOwner("/auth/signout-everywhere", { method: "POST" });
    if (!answer?.ok) {
      setBusy(false);
      return setSaid((now) => ({
        ...now,
        devices: "The server cannot be reached; nothing was signed out.",
      }));
    }
    // This device too: the journal is taken off it, as when signing out.
    await signOutDevice();
    location.replace("/signin");
  };

  return (
    <>
      <h3>How it looks</h3>
      <div className="setting" role="group" aria-label="Theme">
        {THEMES.map(([each, label]) => (
          <button
            key={each}
            type="button"
            className="chip"
            aria-pressed={theme === each}
            disabled={theme === undefined}
            onClick={() => {
              setTheme(each);
              applyTheme(each);
              void save({ theme: each });
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <h3>The lock</h3>
      <div className="setting" role="group" aria-label="Lock after">
        {AFTER.map(([each, label]) => (
          <button
            key={label}
            type="button"
            className="chip"
            aria-pressed={after === each}
            disabled={after === undefined}
            onClick={() => {
              setAfter(each);
              updateLock({ after: each });
              void save({ lock_after_s: each });
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="quiet">
        How long Feed may be out of sight before it asks for the passcode again. The lock keeps the
        journal from eyes, on this device; it is not encryption.
      </p>
      <div className="passcode-change" role="group" aria-label="Change the passcode">
        {(
          [
            ["current", "The passcode now", "current-password"],
            ["passcode", "A new passcode", "new-password"],
            ["confirm", "The new passcode again", "new-password"],
          ] as const
        ).map(([key, label, complete]) => (
          <input
            key={key}
            type="password"
            aria-label={label}
            placeholder={label.toLowerCase()}
            autoComplete={complete}
            value={fields[key]}
            maxLength={200}
            onChange={(event) => setFields({ ...fields, [key]: event.target.value })}
          />
        ))}
        <button
          type="button"
          className="chip"
          disabled={busy || !fields.current || !fields.passcode || !fields.confirm}
          onClick={() => void change()}
        >
          change it
        </button>
        {/* Room is kept for what is said. */}
        <p className="quiet said-line" role="status">
          {said.passcode}
        </p>
      </div>
      <h3>Signed-in devices</h3>
      {devices && (
        <ul className="deck" aria-label="Signed-in devices">
          {devices.map((device) => (
            <li key={device.id}>
              <span>
                {device.name}{" "}
                <span className="quiet">
                  ({device.current ? "this device" : `last seen ${seen(device.last_seen_at)}`}
                  {device.kind === "pwa" ? ", installed" : ""})
                </span>
              </span>
              {!device.current && (
                <button
                  type="button"
                  className="chip"
                  aria-label={`Sign out: ${device.name}`}
                  onClick={() => void signOut(device)}
                >
                  sign out
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="quiet said-line" role="status">
        {said.devices}
      </p>
      <p className="sheet-keys">
        {asking ? (
          <>
            <button
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => void everywhere()}
            >
              yes, everywhere
            </button>
            <button type="button" className="chip" onClick={() => setAsking(false)}>
              no
            </button>
          </>
        ) : (
          <button type="button" className="chip" onClick={() => setAsking(true)}>
            sign out everywhere
          </button>
        )}
      </p>
      <p className="quiet">
        Signing out everywhere ends every session, this one too. Programs with an API token go on
        working until the token is revoked.
      </p>
    </>
  );
}
