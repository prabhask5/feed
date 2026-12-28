"use client";

// A passcode was a phrase once. One of those lets its owner in once more, and a passcode is chosen
// then (spec 05). It goes when nobody can have one any longer.
import { weekday } from "@feed/shared/edition/words";
import type { SetupState } from "@feed/shared/api";
import { call } from "@/lib/client/api";
import { asOwner } from "@/lib/client/owner";
import { Choosing, type Refusal } from "./choosing";

/** Changes it, and says what is wrong if it could not be. */
export async function changePasscode(
  current: string,
  passcode: string,
): Promise<{ version: number } | { code?: string; said: string }> {
  const answer = await asOwner("/auth/passcode/change", {
    method: "POST",
    body: { current, passcode, confirm: passcode },
  });
  if (!answer) return { code: "offline", said: "Your server cannot be reached." };
  if (!answer.ok) {
    const { error } = (await answer.json().catch(() => ({}))) as {
      error?: { code: string; message: string };
    };
    return { code: error?.code, said: error?.message ?? "It could not be changed." };
  }
  const fresh = await call<SetupState>("/setup/state");
  return { version: fresh.ok ? fresh.data.passcode_version : 0 };
}

export function Renewing({
  today,
  old,
  onChosen,
}: {
  today?: string;
  old: string;
  onChosen: (passcode: string, version: number) => Promise<void>;
}) {
  const choose = async (passcode: string): Promise<Refusal | undefined> => {
    const changed = await changePasscode(old, passcode);
    if ("said" in changed) return { said: changed.said, ask: "fresh" };
    await onChosen(passcode, changed.version);
    return undefined;
  };
  return (
    <section
      className={`view renewing-sheet paper-${today ? weekday(today) : 0}`}
      data-view="renewing"
      data-alone
      aria-label="Choose a passcode"
    >
      <Choosing
        first="fresh"
        on
        words={{
          now: ["", ""],
          fresh: ["Choose a passcode", "Six digits, or more"],
          again: ["Once more", "So that it is the one you meant"],
        }}
        about={<p className="say">Feed opens with digits from now on, on every device.</p>}
        onChosen={choose}
      />
    </section>
  );
}
