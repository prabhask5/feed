"use client";

// Where the owner is signed in (spec 05).
import { useState } from "react";
import type { Device } from "@feed/shared/api";
import { journal } from "@/lib/client/journal";
import { signOutDevice } from "@/lib/client/sign-out";
import { asOwner } from "@/lib/client/owner";
import { Arriving, recall, remember, useServer, whenInWords } from "../arriving";
import { useAsk } from "../ask";
import { Key } from "../parts";

const AWAY = "Your server knows them, and it cannot be reached just now.";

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
  const [busy, setBusy] = useState(false);
  const [asking, ask] = useAsk();
  const read = async () => {
    const found = await readDevices();
    setSaid((was) => (!found ? AWAY : was === AWAY ? "" : was));
    setDevices((was) => found ?? was ?? []);
    return !!found;
  };
  useServer(read);
  const signOut = async (device: Device) => {
    const isSure = await ask({
      question: `Sign out ${device.name}?`,
      about: "It has to sign in again to come back.",
      verb: "Sign out",
    });
    if (!isSure) return;
    const answer = await asOwner(`/devices/${device.id}`, { method: "DELETE" });
    if (!answer) return setSaid("Your server cannot be reached. Nothing was signed out.");
    // (Without a way in to the database the server cannot, and says what it needs.)
    if (!answer.ok) {
      const { error } = (await answer.json()) as { error: { message: string } };
      return setSaid(error.message);
    }
    setSaid(`${device.name} is signed out.`);
    await read();
  };
  const leave = async (everywhere: boolean) => {
    if (busy) return;
    // What would be lost is counted as it is asked, and not when the page was opened.
    const { unsent } = await (await journal()).status();
    const lost =
      unsent > 0
        ? ` ${unsent === 1 ? "One change has" : `${unsent} changes have`} not been sent yet, and would be lost.`
        : "";
    const isSure = await ask(
      everywhere
        ? {
            question: "Sign out everywhere?",
            about: `Every device is signed out, this one too. Tokens go on working.${lost}`,
            verb: "Sign out",
          }
        : {
            question: "Sign out here?",
            about: `Your thoughts are taken off this device. They stay in your Supabase.${lost}`,
            verb: "Sign out",
          },
    );
    if (!isSure) return;
    setBusy(true);
    if (everywhere) {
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
      {asking}
      <Arriving
        what="devices"
        label="Signed-in devices"
        lines={devices}
        line={(device) => (
          <>
            <span>
              {device.name}
              <small>
                {device.current ? "Here now" : `Last seen ${whenInWords(device.last_seen_at)}`}
              </small>
            </span>
            {device.current ? (
              <b className="this-one">This one</b>
            ) : (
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
      <div className="two-keys">
        <Key disabled={busy} onClick={() => void leave(false)}>
          Sign out here
        </Key>
        <Key disabled={busy} onClick={() => void leave(true)}>
          Sign out everywhere
        </Key>
      </div>
      <p className="note" role="status">
        {said || "Tokens go on working. Stop them under API tokens."}
      </p>
    </>
  );
}
