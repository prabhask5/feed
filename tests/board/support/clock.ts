// A clock that a test holds in its hand. In the page it stands in for the time of day, the timers,
// the frames and every animation, so that two pages can be stopped at the same moment of the same
// movement and compared.
import type { Page } from "@playwright/test";

interface Held {
  hold: () => void;
  /** Lets this much time pass, with everything that falls due in it. */
  pass: (ms: number) => Promise<void>;
  /** Whether anything is moving that will arrive. */
  moving: () => boolean;
}
type WithClock = Window & { __clock: Held };

function install(start: number): void {
  const real = {
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    frame: window.requestAnimationFrame.bind(window),
    now: performance.now.bind(performance),
    Date,
    animate: Element.prototype.animate,
  };
  const zero = real.now();
  let held = false;
  let heldAt = 0;
  let passed = 0;
  /** Milliseconds since the page began, by this clock. */
  const now = () => (held ? passed : passed + real.now() - heldAt);
  heldAt = zero;

  interface Due {
    at: number;
    run: () => void;
    every?: number;
  }
  let count = 1_000_000;
  const due = new Map<number, Due>();
  const frames = new Map<number, FrameRequestCallback>();
  let pump: number | undefined;
  /** While it is not held, the clock keeps real time by itself. */
  const beat = () => {
    pump = undefined;
    if (held) return;
    runDue();
    schedule();
  };
  const schedule = () => {
    if (held || pump !== undefined || due.size === 0) return;
    const next = Math.min(...[...due.values()].map((each) => each.at));
    pump = real.setTimeout(beat, Math.max(0, next - now()));
  };
  const runDue = () => {
    for (;;) {
      const next = [...due]
        .filter(([, each]) => each.at <= now())
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) return;
      const [id, each] = next;
      if (each.every === undefined) due.delete(id);
      else each.at += Math.max(1, each.every);
      each.run();
    }
  };
  const timer = (run: TimerHandler, ms = 0, args: unknown[], every?: number) => {
    const id = ++count;
    due.set(id, {
      at: now() + Math.max(0, Number(ms) || 0),
      run: () => (run as (...args: unknown[]) => void)(...args),
      ...(every === undefined ? {} : { every }),
    });
    if (pump !== undefined) real.clearTimeout(pump);
    pump = undefined;
    schedule();
    return id;
  };
  const drop = (id?: number) => {
    if (id !== undefined && !due.delete(id)) real.clearTimeout(id);
  };
  Object.assign(window, {
    setTimeout: (run: TimerHandler, ms?: number, ...args: unknown[]) => timer(run, ms, args),
    setInterval: (run: TimerHandler, ms?: number, ...args: unknown[]) =>
      timer(run, ms, args, ms ?? 0),
    clearTimeout: drop,
    clearInterval: drop,
    requestAnimationFrame: (run: FrameRequestCallback) => {
      const id = ++count;
      frames.set(id, run);
      if (!held)
        real.frame(() => {
          if (!held && frames.delete(id)) run(now());
        });
      return id;
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  });
  performance.now = now;
  class Moment extends real.Date {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(start + now());
      else super(...(args as [number]));
    }
    static override now() {
      return start + now();
    }
  }
  window.Date = Moment as DateConstructor;

  // Animations are stopped where the clock is, and brought along when it goes on.
  const begun = new Map<Animation, number>();
  const take = (animation: Animation, at: number) => {
    begun.set(animation, at);
    animation.pause();
    animation.currentTime = 0;
  };
  Element.prototype.animate = function (...args) {
    const animation = real.animate.apply(this, args);
    if (held) take(animation, now());
    return animation;
  };
  const bring = () => {
    for (const animation of document.getAnimations()) {
      const timing = animation.effect?.getComputedTiming();
      if (!timing) continue;
      // (A transition begins by itself: it is taken up where it is first seen.)
      if (!begun.has(animation)) take(animation, now());
      const at = now() - (begun.get(animation) as number);
      const end = Number(timing.endTime);
      if (at >= end && Number.isFinite(end)) {
        begun.delete(animation);
        animation.finish();
      } else animation.currentTime = at;
    }
  };
  const breathe = async (times: number) => {
    for (let i = 0; i < times; i++) await new Promise((done) => real.setTimeout(done, 0));
  };
  const clock: Held = {
    hold() {
      passed = now();
      held = true;
      // What was moving already goes on from where it is.
      for (const animation of document.getAnimations()) {
        const at = Number(animation.currentTime ?? 0);
        take(animation, now() - at);
        animation.currentTime = at;
      }
    },
    async pass(ms) {
      const until = passed + ms;
      do {
        passed = Math.min(until, passed + 8);
        runDue();
        bring();
        for (const [id, run] of [...frames]) {
          frames.delete(id);
          run(now());
        }
        // What was waiting for any of it runs now: it may ask for something at this same moment.
        await breathe(2);
        runDue();
        bring();
      } while (passed < until);
      await breathe(1);
    },
    moving: () =>
      document.getAnimations().some(
        (each) =>
          Number.isFinite(Number(each.effect?.getComputedTiming().endTime)) ||
          // (The roller goes on until something is there.)
          (each.effect as KeyframeEffect).target?.classList.contains("roller"),
      ),
  };
  (window as unknown as WithClock).__clock = clock;
}

/** Puts the clock into every page this one opens, at a time of day. */
export const withClock = (page: Page, start: Date) => page.addInitScript(install, start.getTime());
export const hold = (page: Page) =>
  page.evaluate(() => (window as unknown as WithClock).__clock.hold());
export const pass = (page: Page, ms: number) =>
  page.evaluate((for_) => (window as unknown as WithClock).__clock.pass(for_), ms);

/** Holds the clock still until something moves: what is read meanwhile takes no time. */
export async function begins(page: Page): Promise<void> {
  for (let i = 0; i < 400; i++) {
    const moving = await page.evaluate(async () => {
      const { __clock } = window as unknown as WithClock;
      await __clock.pass(0);
      return __clock.moving();
    });
    if (moving) {
      // What begins at the same moment may be a drawing later on a busy machine. A transition goes by
      // itself until it is taken hold of, and is put back to its beginning then.
      await page.waitForTimeout(100);
      await pass(page, 0);
      // (Chromium draws one that was put back only once its time has changed.)
      return page.evaluate(() => {
        for (const each of document.getAnimations())
          each.currentTime = Number(each.currentTime ?? 0) + 0.02;
      });
    }
    await page.waitForTimeout(10);
  }
  throw new Error("Nothing began to move.");
}
