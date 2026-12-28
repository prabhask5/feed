// The lock of the installed app (spec 05): what the device keeps so that it can lock and
// unlock by itself, and the rule for when it is locked. Everything here is the device's own;
// nothing waits on the network. The lock is a privacy screen, not encryption.
import { kept } from "./demo";

/** What the device keeps, in localStorage: read in one go before the first paint. */
export interface LockState {
  /** argon2id of the passcode with a salt of this device's, as an encoded string. */
  verifier: string;
  /** How many squares there are. A phrase is from before passcodes were digits only. */
  shape: { kind: "digits" | "phrase"; length: number | null };
  /** Seconds in the background before the lock returns. 0: at once. Null: never. */
  after: number | null;
  /** Which passcode the verifier was made from, as the server numbers them. */
  version: number;
  /** The server has a newer passcode: the next unlock is checked there, and makes a new verifier. */
  stale: boolean;
  /** Wrong passcodes in a row on this device, and until when it will not take another. */
  fails: number;
  until: number;
  /** The passkeys of this address that open it as well (see passkey.ts). */
  passkeys?: string[];
}

export const LOCK_KEY = "fd-lock";
/** When the app was last on screen, in epoch milliseconds. Its own key: it is written often. */
export const SEEN_KEY = "fd-lock-seen";
/** This device has signed out, and the server does not know it yet (see sign-out.ts). */
export const LEFT_KEY = "fd-left";
export const DEFAULT_AFTER_S = 300;

/** Whether the app is locked now, given what the device keeps and when it was last on screen. */
export function shouldLock(
  state: Pick<LockState, "after"> | null,
  seen: number | null,
  now: number,
): boolean {
  if (!state) return false; // Nobody has signed in on this device: there is nothing to lock.
  if (state.after === null) return false;
  if (seen === null) return true;
  return now - seen >= state.after * 1000;
}

/**
 * The same rule as a script that runs before the page is painted, so that a locked app never
 * shows what is behind the lock, not even for a frame. A unit test holds the two together.
 */
export const LOCK_SCRIPT = `(function(){try{var d=document.documentElement;if(!d.dataset.demo&&localStorage.getItem("${LEFT_KEY}")&&!/^\\/(signin|setup)/.test(location.pathname))location.replace("/signin?left");var k=d.dataset.demo?sessionStorage:localStorage,s=JSON.parse(k.getItem("${LOCK_KEY}")||"null");if(!s||s.after===null)return;var t=Number(k.getItem("${SEEN_KEY}"));if(!t||Date.now()-t>=s.after*1000)d.dataset.lock="locked"}catch(e){}})()`;

export function readLock(): LockState | null {
  try {
    const state = JSON.parse(kept().getItem(LOCK_KEY) ?? "null") as LockState | null;
    return state && typeof state.verifier === "string" ? state : null;
  } catch {
    return null;
  }
}

export function writeLock(state: LockState): void {
  kept().setItem(LOCK_KEY, JSON.stringify(state));
}

export function updateLock(patch: Partial<LockState>): LockState | null {
  const now = readLock();
  if (!now) return null;
  const next = { ...now, ...patch };
  writeLock(next);
  return next;
}

function readSeen(): number | null {
  const seen = Number(kept().getItem(SEEN_KEY));
  return seen > 0 ? seen : null;
}

export function stampSeen(now = Date.now()): void {
  kept().setItem(SEEN_KEY, String(now));
}

export function isLocked(now = Date.now()): boolean {
  return shouldLock(readLock(), readSeen(), now);
}

// Wrong passcodes on the device: four are free, the fifth costs 30 seconds, and every one
// after that twice as long, up to an hour. The server's rule (spec 05), kept by the device.
const FREE = 5;

export function waitAfter(fails: number): number {
  return fails < FREE ? 0 : Math.min(30_000 * 2 ** Math.min(fails - FREE, 20), 3_600_000);
}

/** Counts a wrong passcode. Gives how long the device now waits, in milliseconds. */
export function countFailure(now = Date.now()): number {
  const state = readLock();
  if (!state) return 0;
  const fails = state.fails + 1;
  const wait = waitAfter(fails);
  writeLock({ ...state, fails, until: wait ? now + wait : 0 });
  return wait;
}

/** How long the device still waits before it takes a passcode, in milliseconds. */
export function waiting(now = Date.now()): number {
  return Math.max(0, (readLock()?.until ?? 0) - now);
}
