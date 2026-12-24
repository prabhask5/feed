// The first time on a device: the back issues come off a rotary press (spec 23). The machine is
// drawn once; what turns is turned by the browser, and a paper falls on the pile for each batch
// that has been brought.
import { isStill, move, TIMES } from "./motion.ts";

const piece = (className: string, style: Partial<CSSStyleDeclaration>, html = ""): HTMLElement => {
  const made = document.createElement("div");
  made.className = className;
  made.innerHTML = html;
  Object.assign(made.style, style);
  return made;
};

const SPOKES =
  '<g class="spokes"><path d="M-40 0H40M0-40V40M-28-28L28 28M-28 28L28-28"/></g><circle class="hub" r="13"/>';
const CROSS = '<path class="cross" d="M-34 0H34M0-34V34"/>';
const REEL =
  '<g class="turns"><circle r="40"/><circle r="31"/><circle r="22"/></g><circle class="hub" r="11"/><path class="end" d="M0-50V-14"/>';

export interface Rotary {
  /** Some more have been brought: `share` of all of them, from 0 to 1. */
  printed: (share: number) => void;
  /** Where the newest paper lies, for what comes after. */
  top: () => Element;
  stop: () => void;
}

/** Puts the machine into an empty room, and starts it. */
export function rotary(room: HTMLElement): Rotary {
  const width = room.clientWidth || 390;
  const k = Math.max(1, Math.min(1.5, width / 390));
  const left = (width - 390 * k) / 2;
  const px = (n: number) => `${n * k}px`;
  const x = (n: number) => `${left + n * k}px`;
  const add = (made: HTMLElement) => {
    room.append(made);
    return made;
  };
  const running: Animation[] = [];
  const turns = (target: Element | null, ms: number, way: 1 | -1) => {
    if (!target || isStill()) return;
    running.push(
      target.animate([{ transform: "none" }, { transform: `rotate(${360 * way}deg)` }], {
        duration: ms,
        iterations: Infinity,
      }),
    );
  };

  room.replaceChildren();
  add(piece("floor", {}));
  const block = (cx: number, y: number, w: number, h: number) =>
    add(piece("iron", { left: x(cx - w / 2), top: px(y), width: px(w), height: px(h) }));
  block(62, 150, 12, 110);
  block(190, 62, 16, 198);
  block(268, 130, 12, 130);
  block(165, 250, 250, 12);
  const webs = [
    [62, 103, 124, 58, false],
    [124, 58, 190, 128, false],
    [190, 128, 268, 118, true],
    [268, 118, 288, 178, true],
  ] as const;
  for (const [x1, y1, x2, y2, inked] of webs) {
    const strip = piece("strip", {});
    if (!isStill())
      running.push(
        strip.animate([{ transform: "translateX(-60px)" }, { transform: "none" }], {
          duration: 260,
          iterations: Infinity,
        }),
      );
    const web = piece(inked ? "web inked-web" : "web", {
      left: x(x1),
      top: px(y1 - 4.5),
      width: px(Math.hypot(x2 - x1, y2 - y1)),
      transform: `rotate(${Math.atan2(y2 - y1, x2 - x1)}rad)`,
    });
    web.append(strip);
    add(web);
  }
  const wheel = (
    cx: number,
    cy: number,
    r: number,
    name: string,
    inside: string,
    ms: number,
    way: 1 | -1 = 1,
  ) => {
    const made = add(
      piece(
        `wheel-of-press ${name}`,
        { left: x(cx - r), top: px(cy - r), width: px(r * 2), height: px(r * 2) },
        `<svg viewBox="-50 -50 100 100"><circle class="face-of-press" r="50"/>${inside}</svg>`,
      ),
    );
    turns(made.firstElementChild, ms, way);
    return made;
  };
  const reel = wheel(62, 150, 47, "reel", REEL, 2600);
  wheel(124, 66, 11, "guide", CROSS, 500);
  wheel(190, 90, 37, "inked-cylinder", SPOKES, 1250);
  wheel(190, 166, 37, "pale-cylinder", SPOKES, 1250, -1);
  wheel(268, 126, 12, "guide", CROSS, 540);
  add(piece("chute", { left: x(276), top: px(172), width: px(30), height: px(30) }));

  const pile: HTMLElement[] = [];
  let shown = 0;
  const drop = () => {
    const y = 250 - pile.length * 8;
    const paper = add(
      piece(`folded-paper paper-${shown % 7}`, {
        left: x(316),
        top: px(y),
        width: px(58),
        height: px(9),
      }),
    );
    shown++;
    pile.push(paper);
    void move(
      paper,
      [
        { transform: `translate(${-54 * k}px,${(196 - y) * k}px) scaleX(.5) rotate(8deg)` },
        {
          transform: `translate(${-30 * k}px,${(204 - y) * k}px) scaleX(.8) rotate(-14deg)`,
          offset: 0.4,
        },
        { transform: "none" },
      ],
      TIMES.paperFalls,
      "inOut",
    );
    // The pile is taken away from under, and what is on it comes down.
    if (pile.length > 11) {
      pile.shift()?.remove();
      pile.forEach((each, i) => {
        each.style.top = px(250 - i * 8);
        if (i < pile.length - 1)
          void move(each, [{ transform: `translateY(${-8 * k}px)` }, { transform: "none" }], 180);
      });
    }
  };
  drop();
  // Papers go on falling while the next batch is on its way: the machine does not stand still.
  const beat = isStill() ? undefined : setInterval(drop, TIMES.pressBeats);
  let share = 0;
  return {
    printed: (now) => {
      const was = 1 - share * 0.45;
      share = Math.max(share, Math.min(1, now));
      const next = 1 - share * 0.45;
      reel.style.transform = `scale(${next})`;
      void move(
        reel,
        [{ transform: `scale(${was})` }, { transform: `scale(${next})` }],
        250,
        "steady",
      );
    },
    top: () => pile.at(-1) as Element,
    stop: () => {
      clearInterval(beat);
      for (const animation of running) animation.cancel();
    },
  };
}
