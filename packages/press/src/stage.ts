// The stage: the sheets of the app, one of them on show, and the ways from one to another.
//
// A sheet is an element with `data-view`, directly inside the stage; the stage alone decides
// which of them is hidden. Beside them is an empty element with `data-air`, where copies of sheets
// are folded, turned and thrown: what flies is always a copy, and the sheet itself is there,
// whole, the moment the copy is gone.
//
// On a wide stage a sheet with `data-always` (the blank page) stays beside whatever is on show,
// unless that is `data-alone` (the lock).
// Inside a sheet these are looked for:
//
//   data-scroll    the part that scrolls, and in it
//   data-body      what is printed on it
//   data-headline  the words that a story carries with it when it opens and closes
//   data-beside    what is around those words, and is only faded: when the story opens, with its
//                  "fact"s one after another, and what is "there" at once; all of it when it closes
//   data-story     a story among others, by its id
//   data-moves     something around the stories that goes along when they make room, by its name
import { drawingOf, ink } from "./drawing.ts";
import {
  CURVES,
  type Frame,
  hurry,
  isStill,
  keepMoving,
  move,
  moveAway,
  run,
  TIMES,
  unseen,
} from "./motion.ts";
import { solveAll } from "./type.ts";

/** A place on the stage, from its top left corner. */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** From this width the blank page has a place of its own beside the paper. */
export const WIDE = 900;
const ROLLER = 34;
/** How far a sheet behind another draws back. */
const BEHIND: Frame = { transform: "scale(.95)", opacity: 0.5 };
const THERE: Frame = { transform: "none", opacity: 1 };

const element = (className: string, ...children: Element[]): HTMLDivElement => {
  const made = document.createElement("div");
  made.className = className;
  made.append(...children);
  return made;
};

const put = (box: HTMLElement, { x, y, width, height }: Place): void => {
  Object.assign(box.style, {
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
};

const find = (root: Element, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`The sheet has no ${selector}.`);
  return found;
};

/** How far on its way the lower half of an opening paper is when only its edge is seen (90 of the 179
 * degrees that it turns from 0.3 of the way on). */
const ON_EDGE = 0.3 + 0.7 * (89 / 179);

/** A copy of a sheet as it now looks: where it is scrolled to, what is drawn and what is typed. */
interface Copy {
  sheet: HTMLElement;
  into: (parent: Element, before?: Element) => HTMLElement;
}

export class Stage {
  readonly root: HTMLElement;
  readonly #air: HTMLElement;
  /** A sheet that has been raised, and is not on show yet. */
  #raised: string | undefined;
  #on: string;
  /** How far down sheets are to begin: one that is not on show cannot be scrolled. */
  readonly #begin = new Map<string, number>();
  #last: Promise<void> = Promise.resolve();
  #leave = () => {};

  constructor(root: HTMLElement) {
    this.root = root;
    this.#air = find(root, ":scope > [data-air]");
    this.#on = find(root, ":scope > [data-view]:not([hidden])").dataset.view as string;
  }

  view(name: string): HTMLElement {
    return find(this.root, `:scope > [data-view="${name}"]`);
  }

  /** Whether the blank page stays beside what is on show. */
  get wide(): boolean {
    return this.root.clientWidth >= WIDE;
  }

  /** The name of the sheet on show: on a wide stage, of the one beside the blank page. */
  get current(): string {
    return this.#on;
  }

  /** The next time a sheet is there it begins `at` so far down, and not where it was left. */
  beginAt(name: string, at: number): void {
    this.#begin.set(name, at);
  }
  /** The part of a sheet that scrolls. */
  scroller(name: string): HTMLElement {
    return find(this.view(name), "[data-scroll]");
  }
  #scroll(name: string, at = this.#begin.get(name)): void {
    this.#begin.delete(name);
    if (at !== undefined) this.scroller(name).scrollTop = at;
  }

  /** A sheet that is about to be seen is there. */
  #lay(name: string): HTMLElement {
    const sheet = this.view(name);
    sheet.hidden = false;
    this.#scroll(name);
    return sheet;
  }

  /** Puts a sheet on show at once, with everything on it inked. */
  show(name: string): void {
    if (this.#raised === name) this.#raised = undefined;
    const alone = this.view(name).dataset.alone !== undefined;
    for (const sheet of this.root.querySelectorAll<HTMLElement>(":scope > [data-view]")) {
      if (sheet.dataset.view === this.#raised) continue;
      const beside = this.wide && !alone && sheet.dataset.always !== undefined;
      sheet.hidden = sheet.dataset.view !== name && !beside;
      Object.assign(sheet.style, { visibility: "", transform: "", zIndex: "" });
    }
    this.#on = name;
    ink(this.#lay(name));
  }

  /** Where something is on the stage. */
  place(target: Element): Place {
    const stage = this.root.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    return {
      x: box.left - stage.left,
      y: box.top - stage.top,
      width: box.width,
      height: box.height,
    };
  }

  /**
   * One thing after another. What is asked for while something still moves is not kept waiting:
   * the movement arrives at once, and the next begins.
   */
  async next(step: () => Promise<void>): Promise<void> {
    const before = this.#last;
    this.#leave();
    const mine = (async () => {
      let over = false;
      void before.finally(() => (over = true)).catch(() => {});
      await Promise.resolve();
      while (!over) {
        hurry(this.root);
        await new Promise((done) => setTimeout(done, 0));
      }
      await step();
    })();
    this.#last = mine.catch(() => {});
    return mine;
  }

  // ── Paper ────────────────────────────────────────────────────────────────

  /**
   * A folded paper leaves `from`, comes near and opens downwards. Out of a sheet that had the whole
   * of a wide stage, the blank page comes with it.
   */
  async unfold(name: string, from: Place): Promise<void> {
    const behind = this.view(this.current);
    const sheet = this.#lay(name);
    const beside =
      this.wide && behind.dataset.alone !== undefined
        ? this.root.querySelector<HTMLElement>(":scope > [data-always]")
        : null;
    const opening = beside && beside !== sheet ? [beside, sheet] : [sheet];
    for (const each of opening) {
      each.hidden = false;
      ink(each);
    }
    await Promise.all([
      ...opening.map((each) => this.#fold(each, from, false)),
      behind === sheet ? undefined : move(behind, [THERE, BEHIND], TIMES.paperOpens, "inOut"),
    ]);
    this.show(name);
  }

  /** The paper on show folds up and goes to its place on another sheet. */
  async foldOnto(name: string, to: () => Place): Promise<void> {
    const sheet = this.view(this.current);
    const under = this.#lay(name);
    ink(under);
    const folding = this.#fold(sheet, to(), true);
    await Promise.all([folding, move(under, [BEHIND, THERE], TIMES.paperFolds, "inOut")]);
    this.show(name);
  }

  async #fold(sheet: HTMLElement, away: Place, closing: boolean): Promise<void> {
    const at = this.place(sheet);
    const half = at.height / 2;
    const paper = [...sheet.classList].filter((name) => name.startsWith("paper-")).join(" ");
    const top = element("half");
    const face = element("face");
    const back = element("back");
    const flap = element(`flap-of-paper ${paper}`, face, back);
    const whole = element("folding", top, flap);
    put(whole, at);
    const upper = this.#copy(sheet).into(top);
    const lower = this.#copy(sheet).into(face);
    put(upper, { ...at, x: 0, y: 0 });
    put(lower, { ...at, x: 0, y: -half });
    this.#air.append(whole);
    this.#scrollAlike(sheet, upper, lower);
    sheet.style.visibility = "hidden";

    const small = `translate(${away.x - at.x}px,${away.y - at.y}px) scale(${away.width / at.width},${away.height / half})`;
    const flight: Frame[] = [
      { transform: small, opacity: 0, offset: 0 },
      { transform: small, opacity: 1, offset: 0.09 },
      { transform: `translate(0px,${at.height * 0.2}px) scale(.94)`, opacity: 1, offset: 0.55 },
      { transform: "none", opacity: 1, offset: 1 },
    ];
    const opening: Frame[] = [
      { transform: "rotateX(179deg)", offset: 0 },
      { transform: "rotateX(179deg)", offset: 0.3 },
      { transform: "rotateX(0deg)", offset: 1 },
    ];
    const way = (frames: Frame[]) =>
      closing
        ? frames.map((frame) => ({ ...frame, offset: 1 - (frame.offset ?? 0) })).reverse()
        : frames;
    const ms = closing ? TIMES.paperFolds : TIMES.paperOpens;
    await Promise.all([
      move(whole, way(flight), ms, "inOut"),
      move(flap, way(opening), ms, "inOut"),
      // Each side is only there for its part of the way, as when the paper turns over (see `turnTo`):
      // in Safari too the keys are seen through the back of the sheet, upside down.
      ...(
        [
          [face, 0],
          [back, 1],
        ] as const
      ).map(([side, first]) =>
        move(
          side,
          way(
            [0, ON_EDGE, ON_EDGE, 1].map((offset, i) => ({
              opacity: i < 2 ? first : 1 - first,
              offset,
            })),
          ),
          ms,
          "inOut",
        ),
      ),
    ]);
    whole.remove();
    sheet.style.visibility = "";
  }

  /** The paper turns over: 1 to its back, -1 to its front. What is drawn there is inked after. */
  async turnTo(name: string, direction: 1 | -1): Promise<void> {
    const from = this.view(this.current);
    const to = this.view(name);
    if (from === to) return;
    this.#lay(name);
    const inked = direction < 0;
    const drawings = this.#drawings(to);
    for (const draw of drawings) draw(inked ? 1 : 0);

    const at = this.place(from);
    const front = element("face");
    const back = element("face behind");
    const card = element("card", front, back);
    const turning = element("turning", card);
    put(turning, at);
    this.#air.append(turning);
    for (const [sheet, face] of [
      [from, front],
      [to, back],
    ] as const) {
      const copy = this.#copy(sheet).into(face);
      put(copy, { ...at, x: 0, y: 0 });
      this.#scrollAlike(sheet, copy);
    }
    from.style.visibility = to.style.visibility = "hidden";
    // Each side is only there for its half of the turn. That the back of a face is hidden is not left
    // to `backface-visibility`: Firefox shows what lies in a layer of its own on it, as the keys do.
    const half = (side: Element, there: [number, number]) =>
      move(
        side,
        [0, 0.5, 0.5, 1].map((offset, i) => ({ opacity: there[i < 2 ? 0 : 1] as number, offset })),
        TIMES.paperTurns,
        "inOut",
      );
    await Promise.all([
      half(front, [1, 0]),
      half(back, [0, 1]),
      move(
        card,
        [
          { transform: "none" },
          { transform: `scale(.86) rotateY(${-90 * direction}deg)` },
          { transform: `rotateY(${-180 * direction}deg)` },
        ],
        TIMES.paperTurns,
        "inOut",
      ),
    ]);
    this.show(name);
    if (!inked) for (const draw of drawings) draw(0);
    turning.remove();
    void solveAll(to);
    if (!inked) await Promise.all(drawings.map((draw) => run(draw, TIMES.crossword)));
  }

  /** The paper that shows under this one comes up from where it was. `change` lays it out. */
  async bringUp(change: () => void, from: Element): Promise<void> {
    const sheet = this.view(this.current);
    const start = this.place(from).y - this.place(sheet).y;
    const old = this.#copy(sheet).into(this.root, sheet);
    old.inert = true;
    this.#scrollAlike(sheet, old);
    change();
    this.#scroll(this.current, 0);
    const inking = this.#inkAnew(sheet, 200);
    await Promise.all([
      inking,
      move(
        old,
        [{ transform: "none" }, { transform: "translateY(-26%) scale(.95)" }],
        TIMES.under,
        "inOut",
      ),
      move(
        sheet,
        [
          { transform: `translateY(${start}px)`, clipPath: "inset(0px 12px 0px 12px round 12px)" },
          { transform: "none", clipPath: "inset(0px 0px 0px 0px round 0px)" },
        ],
        TIMES.under,
        "inOut",
      ),
    ]);
    old.remove();
  }

  /**
   * The next sheet comes in from the side and covers the one that is there, which stays where it is
   * and only draws back a little. On a wide stage it comes out from under the blank page. What a
   * finger brings comes from the finger's side: `side` 1 is the right, and `from` is how far the
   * finger has moved the sheet that was there. The same sheet can cover itself, with something else
   * on it: `change` puts it there.
   */
  async cover(name: string, change?: () => void, side: 1 | -1 = -1, from = 0): Promise<void> {
    const sheet = this.view(name);
    const same = name === this.current;
    // Where the finger left it is where it starts from.
    if (from) sheet.style.transform = "";
    const old = same ? this.#copy(sheet).into(this.root, sheet) : this.view(this.current);
    if (same) {
      old.inert = true;
      this.#scrollAlike(sheet, old);
    }
    change?.();
    if (same) this.#scroll(name, this.#begin.get(name) ?? 0);
    ink(this.#lay(name));
    const at = this.place(sheet);
    // Its shadow is a thing of its own, so that it can fade as the sheet settles.
    const edge = document.createElement("i");
    const shade = element("shade", edge);
    put(shade, at);
    const props = [shade];
    this.root.append(shade);
    sheet.style.zIndex = "2";
    const beside = this.wide
      ? this.root.querySelector<HTMLElement>(":scope > [data-always]")
      : undefined;
    if (beside && side < 0) {
      const margin = element("margin");
      this.root.append(margin);
      props.push(margin);
      beside.style.zIndex = "4";
    }
    const way: Frame[] = [
      { transform: `translateX(${side * (at.width + (beside ? 22 : 30)) + from}px)` },
      { transform: "none" },
    ];
    const there = from ? `translateX(${from}px)` : "none";
    await Promise.all([
      move(sheet, way, TIMES.covers, "cover"),
      move(shade, way, TIMES.covers, "cover"),
      move(
        edge,
        [{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }],
        TIMES.covers,
        "steady",
      ),
      move(
        old,
        [
          { transform: there, opacity: 1 },
          { transform: from ? `${there} scale(.965)` : "scale(.965)", opacity: 0.45 },
        ],
        TIMES.covers,
        "cover",
      ),
    ]);
    for (const prop of props) prop.remove();
    if (same) old.remove();
    this.show(name);
  }

  /** Stories make room: each goes from where it was to where it is now, and what is new is printed. */
  async shuffle(name: string, change: () => void): Promise<void> {
    const sheet = this.view(name);
    const stories = () => [...sheet.querySelectorAll<HTMLElement>("[data-story]")];
    // What stands around them goes along, each known by its name.
    const around = () => [...sheet.querySelectorAll<HTMLElement>("[data-moves]")];
    // Everything is measured before anything is moved: a long day is laid out once, not once a story.
    const measured = (parts: HTMLElement[], name: "story" | "moves") =>
      new Map(parts.map((part) => [part.dataset[name], { part, at: this.place(part) }]));
    const was = measured(stories(), "story");
    const stood = measured(around(), "moves");
    const lead = stories()[0]?.dataset.story;
    change();
    const now = measured(stories(), "story");
    const stands = measured(around(), "moves");
    const foot = this.root.clientHeight;
    /** Whether anyone can see something go from one place to the other. */
    const seen = (...places: Place[]) => places.some((at) => at.y < foot && at.y + at.height > 0);
    const led = stories()[0]?.dataset.story === lead;
    if (led) for (const draw of this.#drawings(sheet)) draw(1);
    await Promise.all([
      led ? undefined : this.#inkAnew(sheet, 120),
      ...[...stands].map(([name, { part, at }]) => {
        const before = stood.get(name)?.at;
        if (!before || !seen(before, at)) return undefined;
        if (Math.abs(before.y - at.y) + Math.abs(before.height - at.height) < 1) return undefined;
        // The name of the paper is set smaller on a full page, and larger again.
        const scale = name === "name" ? ` scale(${before.height / at.height})` : "";
        if (scale) part.style.transformOrigin = "0 0";
        const across = scale ? before.x - at.x : 0;
        return move(
          part,
          [
            { transform: `translate(${across}px,${before.y - at.y}px)${scale}` },
            { transform: "none" },
          ],
          TIMES.storiesMove,
          "inOut",
        );
      }),
      ...[...now].map(([id, { part: story, at }], i) => {
        const before = was.get(id)?.at;
        if (!seen(at, ...(before ? [before] : []))) return undefined;
        if (!before)
          return move(
            story,
            [{ clipPath: NOTHING }, { clipPath: "inset(0px 0px 0px 0px)" }],
            360,
            "inOut",
            260,
          );
        if (Math.abs(before.x - at.x) + Math.abs(before.y - at.y) < 1) return undefined;
        story.style.transformOrigin = "0 0";
        // On paper of its own: those it goes over are not read through it.
        story.style.background = "var(--paper)";
        return move(
          story,
          [
            {
              transform: `translate(${before.x - at.x}px,${before.y - at.y}px) scale(${Math.min(1.6, before.width / at.width)})`,
            },
            THERE,
          ],
          TIMES.storiesMove,
          "inOut",
          i * 12,
        ).then(() => {
          story.style.background = "";
        });
      }),
    ]);
  }

  /** Thrown away: the sheet tears down the middle, and the page under it closes over the gap. */
  async tear(name: string, change: () => void): Promise<void> {
    const sheet = this.view(this.current);
    const at = this.place(sheet);
    const half = (outline: string, corner: string) => {
      const edge = element("torn-edge");
      const copy = this.#copy(sheet).into(edge);
      put(copy, { ...at, x: 0, y: 0 });
      put(edge, at);
      // The halves are thrown as far as the whole stage is wide, and turn about its corners.
      const torn = element("torn", edge);
      torn.style.transformOrigin = corner;
      edge.style.clipPath = outline;
      this.#air.append(torn);
      this.#scrollAlike(sheet, copy);
      return torn;
    };
    const left = half(TORN_LEFT, "0 100%");
    const right = half(TORN_RIGHT, "100% 100%");
    this.show(name);
    const closing = this.shuffle(name, change);
    await Promise.all([
      move(
        left,
        [
          { transform: "none" },
          { transform: "translate(-9px,3px) rotate(-1.5deg)", offset: 0.3 },
          { transform: "translate(-70%,34%) rotate(-24deg)" },
        ],
        TIMES.tear,
        "fall",
      ),
      move(
        right,
        [
          { transform: "none" },
          { transform: "translate(9px,5px) rotate(1.5deg)", offset: 0.3 },
          { transform: "translate(70%,40%) rotate(26deg)" },
        ],
        TIMES.tear,
        "fall",
      ),
    ]);
    left.remove();
    right.remove();
    await closing;
  }

  /**
   * Has a sheet ready below the foot of the stage. It can be written on from this moment: a phone
   * brings its keyboard up only for a field that is given the cursor by the press itself.
   */
  raise(name: string): void {
    const sheet = this.view(name);
    if (!sheet.hidden) return;
    this.#raised = name;
    sheet.style.transform = "translateY(102%)";
    sheet.style.zIndex = "1";
    sheet.hidden = false;
  }

  /** A blank sheet comes up over whatever is there. */
  async freshSheet(name: string): Promise<void> {
    const old = this.view(this.current);
    const sheet = this.view(name);
    if (old === sheet) return;
    this.raise(name);
    sheet.style.transform = "";
    await Promise.all([
      move(
        old,
        [{ transform: "none" }, { transform: "scale(.95) translateY(-10px)" }],
        TIMES.freshSheet,
        "inOut",
      ),
      move(sheet, [{ transform: "translateY(102%)" }, { transform: "none" }], TIMES.freshSheet),
    ]);
    sheet.style.zIndex = "";
    this.show(name);
  }

  /** A story lifts out of its place on the page and becomes a page of its own. */
  async openStory(name: string, from: Element): Promise<void> {
    const old = this.view(this.current);
    const sheet = this.view(name);
    const words = from.querySelector("[data-headline]") ?? from;
    const start = this.place(words);
    const size = parseFloat(getComputedStyle(words).fontSize);
    const cut = this.#cutOut(sheet, from, 8);
    // Over the page it lifts out of, which may come after it: the papers do.
    sheet.style.zIndex = "1";
    this.#lay(name);
    const headline = find(sheet, "[data-headline]");
    await Promise.all([
      // It is under the story before the last of the facts has come, and must not be back till then.
      moveAway(old, [THERE, { transform: "scale(.94)", opacity: 0.35 }], TIMES.storyOpens, "inOut"),
      ...[...sheet.querySelectorAll('[data-beside=""]')].map((part) =>
        move(part, [{ opacity: 0 }, { opacity: 1 }], 200, "out", 240),
      ),
      ...[...sheet.querySelectorAll('[data-beside="fact"]')].map((part, i) =>
        move(
          part,
          [
            { opacity: 0, transform: "translateY(16px)" },
            { opacity: 1, transform: "none" },
          ],
          260,
          "out",
          230 + i * 45,
        ),
      ),
      move(
        headline,
        [{ transform: this.#from(headline, start, size) }, { transform: "none" }],
        TIMES.storyOpens,
        "inOut",
      ),
      move(sheet, [{ clipPath: cut() }, { clipPath: WHOLE }], TIMES.storyOpens, "inOut"),
    ]);
    this.show(name);
  }

  /** And settles back into it. `onto` finds its place once the page is there again. */
  async closeStory(name: string, onto: () => Element | null): Promise<void> {
    const sheet = this.view(this.current);
    const page = this.#lay(name);
    ink(page);
    const target = onto();
    if (target) {
      const words = target.querySelector("[data-headline]") ?? target;
      const size = parseFloat(getComputedStyle(words).fontSize);
      const headline = find(sheet, "[data-headline]");
      const cut = this.#cutOut(sheet, target, 6);
      sheet.style.zIndex = "1";
      await Promise.all([
        move(page, [{ transform: "scale(.94)", opacity: 0.35 }, THERE], TIMES.storyCloses, "inOut"),
        ...[...sheet.querySelectorAll("[data-beside]")].map((part) =>
          // Gone early, and gone until the sheet is.
          move(
            part,
            [
              { opacity: 1, easing: CURVES.out },
              { opacity: 0, offset: 110 / TIMES.storyCloses },
              { opacity: 0 },
            ],
            TIMES.storyCloses,
            "steady",
          ),
        ),
        move(
          headline,
          [
            { transform: "none", opacity: 1 },
            { opacity: 1, offset: 0.8 },
            { transform: this.#from(headline, this.place(words), size), opacity: 0 },
          ],
          TIMES.storyCloses,
          "inOut",
        ),
        move(sheet, [{ clipPath: WHOLE }, { clipPath: cut() }], TIMES.storyCloses, "inOut"),
      ]);
      sheet.style.zIndex = "";
    }
    this.show(name);
  }

  /** What takes a headline from where it is to another place and size. */
  #from(headline: HTMLElement, place: Place, size: number): string {
    const at = this.place(headline);
    const scale = size / parseFloat(getComputedStyle(headline).fontSize);
    return `translate(${place.x - at.x}px,${place.y - at.y}px) scale(${scale})`;
  }

  /** The part of a sheet that lies over something, with a little room around it. */
  #cutOut(sheet: HTMLElement, over: Element, room: number): () => string {
    const hole = this.place(over);
    return () => {
      const at = this.place(sheet);
      const top = hole.y - at.y - room;
      const left = hole.x - at.x - room;
      const right = at.width - left - hole.width - room * 2;
      const bottom = at.height - top - hole.height - room * 2;
      return `inset(${top}px ${right}px ${bottom}px ${left}px round 6px)`;
    };
  }

  /** The other theme spreads out from the switch that was pressed, or from the moon in the picture. `change` sets it on the stage. */
  async spread(theme: "day" | "night", change: () => void): Promise<void> {
    const sheet = this.view(this.current);
    const stage = this.place(this.root);
    const pressed = sheet.querySelector<HTMLElement>('[aria-label="Night edition"]');
    const moon = sheet.querySelector("canvas");
    const source = pressed ?? moon;
    const at = source ? this.place(source) : { x: 0, y: 0, width: stage.width, height: 120 };
    const x = at.x + at.width * (pressed ? 0.5 : 0.73);
    const y = at.y + at.height * (pressed ? 0.5 : 0.39);
    const far = Math.hypot(Math.max(x, stage.width - x), Math.max(y, stage.height - y));

    // The desk around the sheets changes too: a paper's colours are worked out where its class is.
    const over = element(`over ${this.root.className.match(/paper-\d/)?.[0] ?? ""}`);
    over.dataset.theme = theme;
    this.#air.append(over);
    // Every sheet that is seen: on a wide stage there are two.
    for (const seen of this.root.querySelectorAll<HTMLElement>(
      ":scope > [data-view]:not([hidden])",
    )) {
      const copy = this.#copy(seen).into(over);
      put(copy, this.place(seen));
      this.#scrollAlike(seen, copy);
      const drawn = seen.querySelectorAll("canvas");
      copy.querySelectorAll("canvas").forEach((canvas, i) => drawingOf(canvas, drawn[i])?.(1));
    }
    await move(
      over,
      [
        { clipPath: `circle(0px at ${x}px ${y}px)` },
        { clipPath: `circle(${far}px at ${x}px ${y}px)` },
      ],
      TIMES.night,
      "inOut",
    );
    change();
    ink(sheet);
    over.remove();
  }

  // ── Ink ──────────────────────────────────────────────────────────────────

  /**
   * Shows a sheet whose words are still being read. They have to be laid out by something of
   * their own shape until `ready`, which changes them for the real ones. A short wait is not
   * shown. In a longer one the page is there in blind type, pressed into the paper without ink,
   * and a dry roller goes over it; when the words are there it takes ink at the top and prints
   * them. A line can be read as soon as the roller has left it. `waited`: the short wait is over.
   */
  async read(name: string, ready: Promise<void>, waited = false): Promise<void> {
    const sheet = this.view(name);
    this.show(name);
    const scroll = this.scroller(name);
    const body = find(sheet, "[data-body]");
    const left = new Promise<"left">((done) => (this.#leave = () => done("left")));
    const until = async (...others: Promise<unknown>[]) =>
      Promise.race([ready.then(() => "ready" as const), left, ...others]);

    const uncover = () => {
      sheet.removeAttribute("aria-busy");
      body.style.clipPath = "";
    };
    sheet.setAttribute("aria-busy", "true");
    body.style.clipPath = NOTHING;
    try {
      const soon = isStill() ? await until() : !waited && (await until(unseen()));
      if (soon) {
        uncover();
        ink(sheet);
        return;
      }
      const blind = this.#blind(scroll, body);
      const roller = this.#roller(true);
      const height = scroll.clientHeight + 4;
      const above: Frame = { transform: `translateY(${-ROLLER}px)` };
      const below: Frame = { transform: `translateY(${height}px)` };
      scroll.append(blind);
      sheet.append(roller);
      try {
        const waiting = keepMoving(roller, [above, below], 850);
        if ((await until()) === "left") return;
        const y = new DOMMatrix(getComputedStyle(roller).transform).f;
        waiting?.cancel();
        await move(
          roller,
          [{ transform: `translateY(${y}px)` }, above],
          90 + (80 * Math.max(0, y)) / height,
        );
        roller.classList.remove("dry");
        await this.#print(sheet, body, blind, roller, height);
      } finally {
        blind.remove();
        roller.remove();
      }
    } finally {
      this.#leave = () => {};
      uncover();
    }
  }

  async #print(
    sheet: HTMLElement,
    body: HTMLElement,
    blind: HTMLElement,
    roller: HTMLElement,
    height: number,
  ): Promise<void> {
    const long = body.offsetHeight;
    const ms = TIMES.pagePrinted;
    const top = this.place(body).y;
    const drawings = [...sheet.querySelectorAll("canvas")].map(async (canvas) => {
      const share = Math.max(0, this.place(canvas).y - top) / height;
      const draw = drawingOf(canvas);
      // A crossword fills from its corner, and takes longer over it than the picture of a day.
      const inked = canvas.classList.contains("crossword") ? 560 : 300;
      if (draw) await run(draw, inked, ms * share * 0.9);
    });
    body.style.clipPath = "";
    await Promise.all([
      move(
        blind,
        [
          { clipPath: "inset(-18px 0px 0px 0px)" },
          { clipPath: `inset(${height + 16}px 0px 0px 0px)` },
        ],
        ms,
        "steady",
      ),
      move(
        body,
        [
          { clipPath: `inset(0px 0px ${long + 18}px 0px)` },
          { clipPath: `inset(0px 0px ${long - height - 16}px 0px)` },
        ],
        ms,
        "steady",
      ),
      move(
        roller,
        [{ transform: `translateY(${-ROLLER}px)` }, { transform: `translateY(${height}px)` }],
        ms,
        "steady",
      ),
    ]);
    // The roller has left the page. A large drawing may still be filling.
    blind.remove();
    roller.remove();
    void solveAll(sheet);
    await Promise.all(drawings);
  }

  /** The page's own shape in blind type: a bar for each line of small print, drawing and tile. */
  #blind(scroll: HTMLElement, body: HTMLElement): HTMLElement {
    const blind = element("blind");
    blind.style.height = `${body.offsetHeight}px`;
    const from = scroll.getBoundingClientRect();
    const bar = (box: DOMRect, height = box.height) => {
      if (box.width < 3 || box.top - from.top > from.height + 40) return;
      const line = document.createElement("i");
      put(line, {
        x: box.left - from.left,
        y: box.top - from.top + scroll.scrollTop + (box.height - height) / 2,
        width: box.width,
        height,
      });
      blind.append(line);
    };
    for (const solid of body.querySelectorAll("canvas,[data-solid]"))
      bar(solid.getBoundingClientRect());
    const words = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (words.nextNode()) {
      const text = words.currentNode as Text;
      if (!text.data.trim() || text.parentElement?.closest("[data-solid],[data-unprinted]"))
        continue;
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) bar(line, line.height * 0.56);
    }
    return blind;
  }

  #roller(dry = false): HTMLElement {
    return element(dry ? "roller dry" : "roller", element("grain"));
  }

  /**
   * What was just written is inked by the roller and flies into the paper. `taken` is called as
   * soon as a copy has been made, to empty the sheet: the next thought never waits for this one.
   */
  async printThought(
    name: string,
    words: HTMLTextAreaElement,
    into: Element,
    /** What gives way a little when it lands. */
    lands: Element,
    taken: () => void,
  ): Promise<void> {
    const sheet = this.view(name);
    const at = this.place(sheet);
    const box = this.place(words);
    const icon = this.place(into);
    const height = Math.min(box.height, words.scrollHeight) + 40;
    const top = box.y - at.y - 24;
    // A long thought is printed from where it stands, with its first lines out of sight.
    const away = words.scrollTop;
    const line = (className: string) => {
      const copy = document.createElement("p");
      copy.className = `written ${className}`;
      copy.textContent = words.value;
      copy.style.fontSize = getComputedStyle(words).fontSize;
      put(copy, { x: box.x - at.x, y: 24 - away, width: box.width, height: height + away });
      if (away) copy.style.clipPath = `inset(${away}px 0 0)`;
      return copy;
    };
    const inked = element("inked-words", line(""));
    const roller = this.#roller();
    const paper = [...sheet.classList].filter((name) => name.startsWith("paper-")).join(" ");
    const flying = element(`flying ${paper}`, line("unprinted"), inked, roller);
    put(flying, { x: at.x, y: at.y + top, width: at.width, height });
    this.#air.append(flying);
    taken();
    if (!isStill()) {
      await Promise.all([
        move(
          inked,
          [
            { clipPath: `inset(0px 0px ${height + 16}px 0px)` },
            { clipPath: "inset(0px 0px 0px 0px)" },
          ],
          TIMES.inking,
          "steady",
        ),
        move(
          roller,
          [{ transform: `translateY(${-ROLLER}px)` }, { transform: `translateY(${height}px)` }],
          TIMES.inking,
          "steady",
        ),
      ]);
      roller.remove();
      flying.classList.add("lifted");
      const there = `translate(${icon.x - at.x}px,${icon.y - at.y - top}px) scale(${icon.width / at.width},${icon.height / height})`;
      await move(
        flying,
        [
          { transform: "none", opacity: 1 },
          {
            transform: `translate(${at.width * 0.06}px,${-height * 0.02}px) scale(.88) rotate(-1.5deg)`,
            opacity: 1,
            offset: 0.32,
          },
          { transform: there, opacity: 1, offset: 0.97 },
          { transform: there, opacity: 0 },
        ],
        TIMES.flight,
        "inOut",
      );
    }
    flying.remove();
    // What comes next does not wait for this.
    void move(
      lands,
      [{ transform: "none" }, { transform: "scale(1.35) rotate(-6deg)" }, { transform: "none" }],
      320,
      "snap",
    );
  }

  // ── Copies ───────────────────────────────────────────────────────────────

  /** A picture that was not there before takes ink. On dark paper its ground is light: it fades in. */
  async #inkAnew(sheet: HTMLElement, delay: number): Promise<void> {
    const faded = [...sheet.querySelectorAll("canvas")].map((canvas) =>
      move(canvas, [{ opacity: 0 }, { opacity: 1 }], 260, "out", delay),
    );
    await Promise.all([...faded, ...this.#drawings(sheet).map((draw) => run(draw, 420, delay))]);
  }
  #drawings(sheet: HTMLElement) {
    return [...sheet.querySelectorAll("canvas")].flatMap((canvas) => drawingOf(canvas) ?? []);
  }

  #copy(sheet: HTMLElement): Copy {
    const copy = sheet.cloneNode(true) as HTMLElement;
    copy.removeAttribute("data-view");
    copy.hidden = false;
    copy.style.visibility = "";
    for (const named of copy.querySelectorAll("[id]")) named.removeAttribute("id");
    const drawn = sheet.querySelectorAll("canvas");
    copy.querySelectorAll("canvas").forEach((canvas, i) => {
      const from = drawn[i];
      if (from && from.width > 0) canvas.getContext("2d")?.drawImage(from, 0, 0);
    });
    const typed = sheet.querySelectorAll("textarea");
    copy.querySelectorAll("textarea").forEach((area, i) => {
      area.value = typed[i]?.value ?? "";
      area.autofocus = false;
    });
    return {
      sheet: copy,
      into: (parent, before) => {
        parent.insertBefore(copy, before ?? null);
        return copy;
      },
    };
  }

  /** A copy can only be scrolled once it is on the page. */
  #scrollAlike(sheet: HTMLElement, ...copies: HTMLElement[]): void {
    const from = sheet.querySelector("[data-scroll]");
    if (!from) return;
    for (const copy of copies) find(copy, "[data-scroll]").scrollTop = from.scrollTop;
  }
}

const WHOLE = "inset(0px 0px 0px 0px round 0px)";
const NOTHING = "inset(0px 0px 100% 0px)";

/** Where a sheet tears: down the middle, unevenly. */
const TEAR = Array.from({ length: 15 }, (_, i) => {
  const x = 50 + (i % 2 ? 1 : -1) * (1.5 + ((i * 7) % 5));
  return `${x}% ${(i / 14) * 100}%`;
}).join(",");
const TORN_LEFT = `polygon(0% 0%,${TEAR},0% 100%)`;
const TORN_RIGHT = `polygon(100% 0%,${TEAR},100% 100%)`;
