"use client";

// The passcode, the lock and the passkeys (spec 05).
import { useState } from "react";
import type { Passkey } from "@feed/shared/api";
import { thisDevice } from "@/lib/client/api";
import { updateLock } from "@/lib/client/lock";
import { addPasskey, canHavePasskeys, readPasskeys, removePasskey } from "@/lib/client/passkey";
import { isWaiting, waits } from "@/lib/edition/waits";
import { Arriving, dayInWords, recall, remember, useServer } from "../arriving";
import { useAsk } from "../ask";
import { Key } from "../parts";
import { Sign } from "../signs";
import { Choice, Row, useSettings } from "../rows";
import type { PageProps } from "./pages";

const AWAY = "Your server knows them, and it cannot be reached just now.";
const AFTER: [string, string][] = [
  ["0", "At once"],
  ["60", "A minute"],
  ["300", "Five minutes"],
  ["3600", "An hour"],
  ["never", "Never"],
];

export function Passcodes({ onPage }: PageProps) {
  const [settings, change] = useSettings();
  return (
    <>
      <p className="say">It opens Feed on every device.</p>
      <Row
        name="Change it"
        about="6 to 12 digits. It asks for the one you have first."
        onPress={() => onPage("new-passcode")}
      />
      <label className="row">
        <span>
          Ask for it
          <small>When you come back after</small>
        </span>
        <Choice
          aria-label="Ask for it when you come back after"
          disabled={!settings}
          value={String(settings?.lock_after_s ?? "never")}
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
        </Choice>
      </label>
      <Passkeys />
      <p className="note">
        Forgotten your passcode? Start the container once with <code>RESET_PASSCODE=1</code>.
      </p>
      <p className="note">
        The lock keeps your thoughts from other eyes on this device. It is not encryption.
      </p>
    </>
  );
}

function Passkeys() {
  const [passkeys, setPasskeys] = useState(() => recall<Passkey>("passkeys"));
  const [said, setSaid] = useState("");
  const [asking, ask] = useAsk();
  const read = async () => {
    const found = await readPasskeys();
    if (found) remember("passkeys", found);
    setSaid((was) => (!found ? AWAY : was === AWAY ? "" : was));
    setPasskeys((was) => found ?? was ?? []);
    return !!found;
  };
  useServer(read);
  const add = async (key: Element) => {
    if (isWaiting(key)) return;
    setSaid("");
    const outcome = await waits(key, () => addPasskey(thisDevice().name));
    if (outcome === "failed") return setSaid("It could not be added. Try again.");
    if (outcome === "known") return setSaid("There is one of this device already.");
    if (outcome === "added") await read();
  };
  const remove = async (passkey: Passkey, key: Element) => {
    if (isWaiting(key)) return;
    const isSure = await ask({
      question: "Remove this passkey?",
      about: "It no longer opens Feed. Your passcode does.",
      verb: "Remove it",
    });
    if (!isSure) return;
    setSaid("");
    const isGone = await waits(
      key,
      async () => (await removePasskey(passkey.id)) && (await read(), true),
      Boolean,
    );
    if (!isGone) setSaid("It could not be removed.");
  };
  return (
    <>
      {asking}
      <h3>Passkeys</h3>
      <Arriving
        what="passkeys"
        label="Passkeys"
        lines={passkeys}
        line={(passkey) => (
          <>
            <span>
              <span className="called">{passkey.name}</span>
              <small>
                Added {dayInWords(passkey.created_at)},{" "}
                {passkey.last_used_at ? `used ${dayInWords(passkey.last_used_at)}` : "not used yet"}
                {/* (One of another address opens nothing here.) */}
                {passkey.host !== location.hostname && `, for ${passkey.host}`}
              </small>
            </span>
            <button
              type="button"
              className="small-key"
              aria-label={`Remove: ${passkey.name}`}
              onClick={(event) => void remove(passkey, event.currentTarget)}
            >
              Remove
            </button>
          </>
        )}
        guess={() => (
          <>
            <span>
              This device
              <small>Added today, not used yet</small>
            </span>
            <button type="button" className="small-key" tabIndex={-1}>
              Remove
            </button>
          </>
        )}
      />
      {canHavePasskeys() && (
        <Key onClick={(event) => void add(event.currentTarget)}>
          <Sign name="plus" />
          Add a passkey
        </Key>
      )}
      <p className="note" role="status">
        {said ||
          "Face ID, Touch ID or a security key. A passkey is optional: the passcode always works too."}
      </p>
    </>
  );
}
