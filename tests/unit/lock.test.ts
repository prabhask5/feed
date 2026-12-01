// The lock of the app (spec 05): when the device is locked, and how it counts wrong passcodes.
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  countFailure,
  isLocked,
  LOCK_KEY,
  LOCK_SCRIPT,
  type LockState,
  readLock,
  SEEN_KEY,
  shouldLock,
  waitAfter,
  waiting,
  writeLock,
} from "@web/lib/client/lock.ts";

const NOW = Date.parse("2026-11-30T21:30:00Z");
const MIN = 60_000;
const state = (after: number | null): LockState => ({
  verifier: "$argon2id$v=19$m=32768,t=2,p=1$c2FsdA$aGFzaA",
  shape: { kind: "digits", length: 6 },
  after,
  version: 1,
  stale: false,
  fails: 0,
  until: 0,
  passkey: null,
  asked: false,
});

/** [the timeout in seconds, minutes since the app was last on screen (null: never), locked?] */
const CASES: [number | null, number | null, boolean][] = [
  [300, 0, false],
  [300, 4.9, false],
  [300, 5, true],
  [300, 600, true],
  [300, null, true],
  [0, 0, true],
  [0, null, true],
  [60, 0.5, false],
  [60, 1.5, true],
  [3600, 59, false],
  [3600, 61, true],
  [null, 100_000, false],
  [null, null, false],
];

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  } as Storage;
});

describe("when the app is locked", () => {
  it.each(CASES)("timeout %s s, last on screen %s min ago: locked %s", (after, minutes, locked) => {
    const seen = minutes === null ? null : NOW - minutes * MIN;
    expect(shouldLock(state(after), seen, NOW)).toBe(locked);
    writeLock(state(after));
    if (seen !== null) store.set(SEEN_KEY, String(seen));
    expect(isLocked(NOW)).toBe(locked);
  });

  it("a device nobody has signed in on has nothing to lock", () => {
    expect(shouldLock(null, null, NOW)).toBe(false);
    expect(isLocked(NOW)).toBe(false);
    store.set(LOCK_KEY, "{ not json");
    expect(readLock()).toBeNull();
    expect(isLocked(NOW)).toBe(false);
  });

  it.each(CASES)(
    "the script that runs before the first paint agrees: %s s, %s min",
    (after, minutes, locked) => {
      writeLock(state(after));
      if (minutes !== null) store.set(SEEN_KEY, String(NOW - minutes * MIN));
      const dataset: Record<string, string> = {};
      vm.runInNewContext(LOCK_SCRIPT, {
        localStorage,
        document: { documentElement: { dataset } },
        Date: { now: () => NOW },
        JSON,
        Number,
      });
      expect(dataset.lock === "locked").toBe(locked);
    },
  );

  it("the script leaves a page alone when there is nothing to read, or nothing readable", () => {
    for (const kept of [undefined, "{ not json", "null"]) {
      store.clear();
      if (kept) store.set(LOCK_KEY, kept);
      const dataset: Record<string, string> = {};
      vm.runInNewContext(LOCK_SCRIPT, {
        localStorage,
        document: { documentElement: { dataset } },
        Date,
        JSON,
        Number,
      });
      expect(dataset).toEqual({});
    }
  });
});

describe("wrong passcodes on the device", () => {
  it("four are free, the fifth costs 30 seconds, then twice as long each time up to an hour", () => {
    expect([0, 4, 5, 6, 7, 12, 99].map(waitAfter)).toEqual([
      0, 0, 30_000, 60_000, 120_000, 3_600_000, 3_600_000,
    ]);
  });

  it("are counted on the device, which then waits", () => {
    writeLock(state(300));
    for (let i = 0; i < 4; i++) expect(countFailure(NOW)).toBe(0);
    expect(waiting(NOW)).toBe(0);
    expect(countFailure(NOW)).toBe(30_000);
    expect(readLock()).toMatchObject({ fails: 5, until: NOW + 30_000 });
    expect(waiting(NOW + 10_000)).toBe(20_000);
    expect(waiting(NOW + 31_000)).toBe(0);
    expect(countFailure(NOW + 31_000)).toBe(60_000);
  });
});
