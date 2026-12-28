import type { SetupState } from "@feed/shared/api";
import { call } from "./api";
import { type readLock, updateLock } from "./lock";

/** Open, and with a network, the device asks whether the passcode it knows is still the one. */
export async function askPasscode(known: NonNullable<ReturnType<typeof readLock>>): Promise<void> {
  const answer = await call<SetupState>("/setup/state");
  if (!answer.ok) return;
  const { passcode, passcode_version, passkeys } = answer.data;
  updateLock({ passkeys });
  if (passcode && passcode_version !== known.version) updateLock({ stale: true, shape: passcode });
}
