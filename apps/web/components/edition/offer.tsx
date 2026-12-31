"use client";

// Offers a passkey, once, after a passcode has been chosen (spec 05).
import { useState } from "react";
import { thisDevice } from "@/lib/client/api";
import { addPasskey } from "@/lib/client/passkey";
import { isWaiting, waits } from "@/lib/edition/waits";
import { Key } from "./parts";
import { Sign } from "./signs";

export function Offer({ onDone }: { onDone: () => void }) {
  const [said, setSaid] = useState("");
  const add = async (key: Element) => {
    if (isWaiting(key)) return;
    setSaid("");
    const outcome = await waits(key, () => addPasskey(thisDevice().name));
    if (outcome === "added" || outcome === "known") return onDone();
    if (outcome === "failed") setSaid("It could not be added. Try again, or do it later.");
  };
  return (
    <div className="offer">
      <div className="offer-about">
        <Sign name="passkey" />
        <h1 className="title">Add a passkey?</h1>
        <p className="say">
          Then Face ID or Touch ID opens Feed here. Your passcode goes on working, on every device.
        </p>
      </div>
      <Key main data-go onClick={(event) => void add(event.currentTarget)}>
        <Sign name="passkey" />
        Add a passkey
      </Key>
      <Key className="key light" onClick={onDone}>
        Not now
      </Key>
      <p className="note" role="status">
        {said || "You can add one later, in Settings under Passcode."}
      </p>
    </div>
  );
}
