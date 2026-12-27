// The clock of a journey (spec 18). Held, everything on the page stands still where it is, in the
// middle of a movement too, and goes on from there: what a finger on a film does. It is put in the
// place of the browser's own only while a journey plays.
interface Waiting {
  run: () => void;
  /** When it is due, on this clock. */
  due: number;
  real: number;
}
const real = {
  now: performance.now.bind(performance),
  setTimeout: window.setTimeout.bind(window),
  clearTimeout: window.clearTimeout.bind(window),
  frame: window.requestAnimationFrame.bind(window),
  cancel: window.cancelAnimationFrame.bind(window),
};
/** How far this clock is from the browser's. */
let by = 0;
let stopped: number | undefined;
let nth = 1_000_000;
const timers = new Map<number, Waiting>();
const frames = new Map<number, FrameRequestCallback>();
const paused = new Set<Animation>();
let watch: ReturnType<typeof setInterval> | undefined;

const now = () => stopped ?? real.now() + by;
const arm = (id: number) => {
  const timer = timers.get(id);
  if (!timer || stopped !== undefined) return;
  timer.real = real.setTimeout(
    () => {
      timers.delete(id);
      timer.run();
    },
    Math.max(0, timer.due - now()),
  );
};
const still = () => {
  for (const each of document.getAnimations())
    if (each.playState === "running") {
      each.pause();
      paused.add(each);
    }
};

/** Everything stands still, or goes on. What the bar of the journey itself does is not held. */
export function hold(is: boolean): void {
  if (is === (stopped !== undefined)) return;
  if (is) {
    stopped = now();
    for (const { real: id } of timers.values()) real.clearTimeout(id);
    still();
    // What an answer from the network starts meanwhile stands still as well.
    watch = setInterval(still, 30);
    return;
  }
  clearInterval(watch);
  by = (stopped as number) - real.now();
  stopped = undefined;
  for (const each of paused) if (each.playState === "paused") each.play();
  paused.clear();
  for (const id of timers.keys()) arm(id);
  const late = [...frames];
  frames.clear();
  for (const [id, run] of late) frame(run, id);
}

/** Time that nobody has to sit through: what is waiting for it happens now. */
export function forward(ms: number): void {
  by += ms;
  for (const [id, timer] of timers) {
    real.clearTimeout(timer.real);
    arm(id);
  }
}

function frame(run: FrameRequestCallback, id = ++nth): number {
  if (stopped !== undefined) frames.set(id, run);
  else real.frame((at) => (stopped !== undefined ? frames.set(id, run) : run(at + by)));
  return id;
}

/** Puts this clock in the place of the browser's. Gives what puts that one back. */
export function wind(): () => void {
  const page = window as unknown as Record<string, unknown>;
  page.setTimeout = (run: (...with_: unknown[]) => void, ms = 0, ...with_: unknown[]) => {
    const id = ++nth;
    timers.set(id, { run: () => run(...with_), due: now() + ms, real: 0 });
    arm(id);
    return id;
  };
  page.clearTimeout = (id: number) => {
    const timer = timers.get(id);
    real.clearTimeout(timer?.real ?? id);
    timers.delete(id);
  };
  page.requestAnimationFrame = (run: FrameRequestCallback) => frame(run);
  page.cancelAnimationFrame = (id: number) => (frames.delete(id), real.cancel(id));
  performance.now = now;
  return () => {
    hold(false);
    Object.assign(page, {
      setTimeout: real.setTimeout,
      clearTimeout: real.clearTimeout,
      requestAnimationFrame: real.frame,
      cancelAnimationFrame: real.cancel,
    });
    performance.now = real.now;
  };
}
