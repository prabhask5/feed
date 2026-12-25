// Telling clients that something changed (spec 22): one ear on Realtime for however many ask, one
// look at the newest seq for a burst, and a look every few seconds for what Realtime did not say.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Hub, LINGER_MS, LOOK_EVERY_MS, TOGETHER_MS } from "@web/lib/server/live";

let seq: number;
let looks: number;
let away: boolean;
let hint: (() => void) | undefined;
let opened: number;
let hub: Hub;
beforeEach(() => {
  vi.useFakeTimers();
  [seq, looks, away, hint, opened] = [7, 0, false, undefined, 0];
  hub = new Hub({
    newest: async () => {
      looks++;
      if (away) throw new Error("away");
      return seq;
    },
    hints: (tell) => {
      opened++;
      hint = tell;
      return () => (hint = undefined);
    },
  });
});
afterEach(() => vi.useRealTimers());
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it("says where the journal is, and then each time it has moved on", async () => {
  const tell = vi.fn();
  expect((await hub.join(tell)).seq).toBe(7);
  hint?.();
  await pass(TOGETHER_MS);
  // A hint of something that is no news.
  expect(tell).not.toHaveBeenCalled();
  seq = 8;
  hint?.();
  await pass(TOGETHER_MS);
  expect(tell.mock.calls).toEqual([[8]]);
});

it("tells of a burst once", async () => {
  const tell = vi.fn();
  await hub.join(tell);
  looks = 0;
  for (let i = 0; i < 50; i++) {
    seq++;
    hint?.();
    await pass(TOGETHER_MS / 60);
  }
  await pass(TOGETHER_MS);
  expect(looks).toBe(1);
  expect(tell.mock.calls).toEqual([[57]]);
});

it("finds what Realtime did not say, and goes on after the database was away", async () => {
  const tell = vi.fn();
  await hub.join(tell);
  seq = 9;
  await pass(LOOK_EVERY_MS);
  expect(tell).toHaveBeenLastCalledWith(9);
  away = true;
  seq = 10;
  await pass(LOOK_EVERY_MS * 3);
  expect(tell).toHaveBeenCalledTimes(1);
  away = false;
  await pass(LOOK_EVERY_MS);
  expect(tell).toHaveBeenLastCalledWith(10);
});

it("listens once for everybody, and stops a while after the last has gone", async () => {
  const [one, two] = [vi.fn(), vi.fn()];
  const [first, second] = await Promise.all([hub.join(one), hub.join(two)]);
  expect(opened).toBe(1);
  first.leave();
  first.leave();
  seq = 8;
  await pass(LOOK_EVERY_MS);
  expect(one).not.toHaveBeenCalled();
  expect(two).toHaveBeenCalledWith(8);
  second.leave();
  await pass(LINGER_MS - 1);
  expect(hint).toBeDefined();
  // Back in time: nothing was closed.
  const third = await hub.join(one);
  await pass(LINGER_MS * 2);
  expect([opened, hub.isOpen]).toEqual([1, true]);
  third.leave();
  await pass(LINGER_MS);
  expect([hint, hub.isOpen]).toEqual([undefined, false]);
  looks = 0;
  await pass(LOOK_EVERY_MS * 5);
  expect(looks).toBe(0);
});

it("does not begin when the database is away, and refuses what never hangs up", async () => {
  away = true;
  await expect(hub.join(vi.fn())).rejects.toThrow("away");
  away = false;
  await pass(LINGER_MS);
  expect(hub.isOpen).toBe(false);
  for (let i = 0; i < 20; i++) await hub.join(vi.fn());
  await expect(hub.join(vi.fn())).rejects.toThrow("Too many");
});
