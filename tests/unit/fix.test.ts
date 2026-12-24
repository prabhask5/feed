// Fixes that come after a thought was printed (spec 10).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIX_MAX_AGE_MS, freshFix, LATE_FIX_MS, LateFixes } from "@feed/shared/fix";

beforeEach(() => vi.useFakeTimers({ now: Date.parse("2026-05-03T10:00:00Z") }));
afterEach(() => vi.useRealTimers());

describe("a fix that comes after a thought was printed", () => {
  it("is attached within 30 s, and not after", () => {
    const late = new LateFixes();
    late.stamped("early", Date.now());
    vi.advanceTimersByTime(20_000);
    late.stamped("recent", Date.now());
    vi.advanceTimersByTime(LATE_FIX_MS - 20_000 + 1);
    // 30.001 s after the first stamp and 10.001 s after the second.
    expect(late.arrived(Date.now())).toEqual(["recent"]);
    // The one it was too late for is not asked about again.
    expect(late.count).toBe(0);
    expect(late.arrived(Date.now())).toEqual([]);
  });

  it("is attached at exactly 30 s, to every thought waiting, once", () => {
    const late = new LateFixes();
    late.stamped("a", Date.now());
    late.stamped("b", Date.now());
    vi.advanceTimersByTime(LATE_FIX_MS);
    expect(late.arrived(Date.now())).toEqual(["a", "b"]);
    expect(late.arrived(Date.now())).toEqual([]);
  });

  it("a fix is where the owner is for ten minutes", () => {
    const fix = { lat: 1, lng: 2, accuracy_m: null, at: Date.now() };
    expect(freshFix(undefined, Date.now())).toBe(false);
    expect(freshFix(fix, Date.now())).toBe(true);
    expect(freshFix(fix, Date.now() + FIX_MAX_AGE_MS)).toBe(true);
    expect(freshFix(fix, Date.now() + FIX_MAX_AGE_MS + 1)).toBe(false);
  });
});
