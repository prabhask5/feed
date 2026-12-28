"use client";

// Where the owner is signed in (spec 05).
import { useEffect, useState } from "react";
import type { Device } from "@feed/shared/api";
import { journal } from "@/lib/client/journal";
import { signOutDevice } from "@/lib/client/sign-out";
import { asOwner } from "@/lib/client/owner";
import { settle } from "@/lib/edition/settle";
import { Arriving, dayInWords, recall, remember } from "../arriving";
import { Key } from "../parts";

/** The devices as the server has them, or nothing when it cannot be asked. */
export async function readDevices(): Promise<Device[] | undefined> {
  const answer = await asOwner("/devices");
  if (!answer?.ok) return undefined;
  const { devices } = (await answer.json()) as { devices: Device[] };
  remember("devices", devices);
  return devices;
}

export function Devices() {
  const [devices, setDevices] = useState(() => recall<Device>("devices"));
  const [said, setSaid] = useState("");
  const [unsent, setUnsent] = useState(0);
  const [sure, setSure] = useState<"this" | "everywhere">();
  const [busy, setBusy] = useState(false);
  const read = async () => {
    const found = await readDevices();
    if (!found) setSaid("Your server knows them, and it cannot be reached just now.");
    setDevices((was) => found ?? was ?? []);
  };
  useEffect(() => {
    void read();
  }, []);
  // What would be lost is counted as it is asked for, and not when the page was opened.
  const ask = async (what: "this" | "everywhere") => {
    const { unsent } = await (await journal()).status();
    settle("page", () => {
      setUnsent(unsent);
      setSure(what);
    });
  };
  const signOut = async (device: Device) => {
    const answer = await asOwner(`/devices/${device.id}`, { method: "DELETE" });
    if (!answer?.ok) return setSaid("That device could not be signed out.");
    setSaid(`${device.name} is signed out.`);
    await read();
  };
  const leave = async () => {
    setBusy(true);
    if (sure === "everywhere") {
      const answer = await asOwner("/auth/signout-everywhere", { method: "POST" });
      if (!answer?.ok) {
        setBusy(false);
        return setSaid("Your server cannot be reached. Nothing was signed out.");
      }
    }
    await signOutDevice();
  };
  return (
    <>
      <Arriving
        what="devices"
        label="Signed-in devices"
        lines={devices}
        line={(device) => (
          <>
            <span>
              {device.name}
              <small>
                {device.current ? "Here now" : `Last seen ${dayInWords(device.last_seen_at)}`}
              </small>
            </span>
            {!device.current && (
              <button
                type="button"
                className="small-key"
                aria-label={`Sign out: ${device.name}`}
                onClick={() => void signOut(device)}
              >
                Sign out
              </button>
            )}
          </>
        )}
        guess={(i) => (
          <>
            <span>
              {i ? "Another device" : "This device"}
              <small>{i ? "Last seen today" : "Here now"}</small>
            </span>
            {i > 0 && (
              <button type="button" className="small-key" tabIndex={-1}>
                Sign out
              </button>
            )}
          </>
        )}
      />
      {sure ? (
        <div role="group" aria-label="Are you sure?">
          <p className="say">
            {sure === "this"
              ? "Your thoughts are taken off this device. They stay in your Supabase."
              : "Every device is signed out, this one too. Programs with a token go on working."}
            {unsent > 0 &&
              ` ${unsent === 1 ? "One change has" : `${unsent} changes have`} not been sent yet, and would be lost.`}
          </p>
          <div className="two-keys">
            <Key main disabled={busy} onClick={() => void leave()}>
              Sign out
            </Key>
            <Key disabled={busy} onClick={() => settle("page", () => setSure(undefined))}>
              Stay
            </Key>
          </div>
        </div>
      ) : (
        <div className="two-keys">
          <Key onClick={() => void ask("this")}>Sign out here</Key>
          <Key onClick={() => void ask("everywhere")}>Sign out everywhere</Key>
        </div>
      )}
      <p className="note" role="status">
        {said}
      </p>
    </>
  );
}
