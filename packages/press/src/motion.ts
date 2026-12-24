// One movement, one drawing that runs, and the pace they all share.

/** The four curves. `snap` goes a little past and comes back; `fall` is let go of. */
export const CURVES = {
  out: "cubic-bezier(.2,.8,.2,1)",
  inOut: "cubic-bezier(.6,0,.2,1)",
  snap: "cubic-bezier(.3,1.5,.5,1)",
  fall: "cubic-bezier(.5,0,.9,.4)",
  steady: "linear",
} as const;
export type Curve = keyof typeof CURVES;

/** How long each thing takes, in milliseconds (spec 23, "How it moves"). */
export const TIMES = {
  headline: 200,
  inking: 250,
  flight: 430,
  storyOpens: 420,
  storyCloses: 340,
  paperOpens: 560,
  paperFolds: 520,
  paperTurns: 640,
  crossword: 520,
  under: 480,
  freshSheet: 380,
  sheetSlides: 360,
  dayPasses: 340,
  follows: 460,
  tear: 560,
  storiesMove: 460,
  slip: 380,
  /** The rotary press lets a paper go this often, and it falls for this long. */
  pressBeats: 260,
  paperFalls: 300,
  pagePrinted: 480,
  night: 620,
  pulse: 460,
  /** Nothing is shown of a wait shorter than this. */
  unseen: 120,
} as const;

/** The only properties that ever move: the ones a browser can move without laying out the page. */
export type Frame = {
  transform?: string;
  opacity?: number;
  clipPath?: string;
  offset?: number;
  /** The curve from here to the next one, where it is not the movement's own. */
  easing?: string;
};

let pace = 1;
/** 1 is real time; 5 is five times slower. For looking closely, in the pressroom. */
export function setPace(times: number): void {
  pace = times;
  document.documentElement.style.setProperty("--pace", String(times));
}

/** Whether the owner asked their device for less motion. */
export const isStill = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const wait = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, isStill() ? Math.min(ms, 40) : ms * pace));

/**
 * One movement. It leaves nothing behind: where a thing ends up is what the page's own styles
 * say, so a movement that is cut short is never half way.
 */
export async function move(
  element: Element,
  frames: Frame[],
  ms: number,
  curve: Curve = "out",
  delay = 0,
): Promise<void> {
  if (isStill()) return;
  const animation = element.animate(frames, {
    duration: ms * pace,
    delay: delay * pace,
    easing: CURVES[curve],
    fill: "both",
  });
  try {
    await animation.finished;
    animation.cancel();
  } catch {
    // Cancelled from outside, with its element: there is nothing left to put back.
  }
}

/** Goes on until it is told to stop. Only the roller does this, and only while something is read. */
export function keepMoving(element: Element, frames: Frame[], ms: number): Animation | undefined {
  if (isStill()) return undefined;
  return element.animate(frames, {
    duration: ms * pace,
    easing: "cubic-bezier(.45,0,.55,1)",
    direction: "alternate",
    iterations: Infinity,
  });
}

/** Everything that is moving in `root` arrives at once. */
export function hurry(root: Element): void {
  for (const animation of root.getAnimations({ subtree: true })) {
    if (animation.effect?.getComputedTiming().iterations !== Infinity) animation.finish();
  }
  for (const finish of running) finish();
}

/** A drawing at a moment: 0 is the empty paper, 1 is all of it. */
export type Draw = (progress: number) => void;

const running = new Set<() => void>();

/** Runs a drawing from 0 to 1. */
export function run(draw: Draw, ms: number, delay = 0): Promise<void> {
  if (isStill()) {
    draw(1);
    return Promise.resolve();
  }
  draw(0);
  return new Promise((done) => {
    const start = performance.now() + delay * pace;
    let hurried = false;
    const finish = () => (hurried = true);
    running.add(finish);
    const frame = (now: number) => {
      const progress = hurried ? 1 : Math.min(1, Math.max(0, (now - start) / (ms * pace)));
      draw(progress);
      if (progress < 1) return void requestAnimationFrame(frame);
      running.delete(finish);
      done();
    };
    requestAnimationFrame(frame);
  });
}
