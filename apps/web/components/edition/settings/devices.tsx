"use client";

// Where the owner is signed in (spec 05).
import { useEffect, useState } from "react";
import type { Device } from "@feed/shared/api";
import { journal, signOutDevice } from "@/lib/client/journal";
import { asOwner } from "@/lib/client/owner";
import { longDate } from "@feed/shared/edition/words";
import { Key } from "../parts";

const seen = (iso: string) => {
  const day = iso.slice(0, 10);
  return `Last seen ${longDate(day).split(", ")[1]} ${day.slice(0, 4)}`;
};

export function Devices() {
  const [devices, setDevices] = useState<Device[]>();
  const [said, setSaid] = useState("");
  const [unsent, setUnsent] = useState(0);
  const [sure, setSure] = useState<"this" | "everywhere">();
  const [busy, setBusy] = useState(false);
  const read = async () => {
    const answer = await asOwner("/devices");
    if (answer?.ok) setDevices(((await answer.json()) as { devices: Device[] }).devices);
    else setSaid("Your server knows them, and it cannot be reached just now.");
  };
  useEffect(() => {
    void read();
  }, []);
  // What would be lost is counted as it is asked for, and not when the page was opened.
  const ask = async (what: "this" | "everywhere") => {
    setUnsent((await (await journal()).status()).unsent);
    setSure(what);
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
    location.replace("/signin");
  };
  return (
    <>
      <ul className="list" aria-label="Signed-in devices">
        {devices?.map((device) => (
          <li key={device.id}>
            <span>
              {device.name}
              <small>{device.current ? "This one" : seen(device.last_seen_at)}</small>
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
          </li>
        ))}
      </ul>
      <p className="note" role="status">
        {said}
      </p>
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
            <Key disabled={busy} onClick={() => setSure(undefined)}>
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
    </>
  );
}
