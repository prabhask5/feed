// The stage: the sheets of the app, one of them on show, and the ways from one to another.
//
// A sheet is an element with `data-view`, directly inside the stage; the stage alone decides
// which of them is hidden. Beside them is an empty element with `data-air`, where copies of sheets
// are folded, turned and thrown: what flies is always a copy, and the sheet itself is there,
// whole, the moment the copy is gone. Inside a sheet these are looked for:
//
//   data-scroll    the part that scrolls, and in it
//   data-body      what is printed on it
//   data-headline  the words that a story carries with it when it opens and closes
//   data-beside    what is around those words, and is only faded
import { drawingOf, ink } from "./drawing.ts";
import { hurry, isStill, keepMoving, move, run, TIMES, wait, type Frame } from "./motion.ts";

/** A place on the stage, from its top left corner. */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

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

/** A copy of a sheet as it now looks: where it is scrolled to, what is drawn and what is typed. */
interface Copy {
  sheet: HTMLElement;
  into: (parent: Element, before?: Element) => HTMLElement;
}

export class Stage {
  readonly root: HTMLElement;
  readonly #air: HTMLElement;
  #last: Promise<void> = Promise.resolve();
  #leave = () => {};

  constructor(root: HTMLElement) {
    this.root = root;
    this.#air = find(root, ":scope > [data-air]");
  }

  view(name: string): HTMLElement {
    return find(this.root, `:scope > [data-view="${name}"]`);
  }

  /** The name of the sheet on show. */
  get current(): string {
    return find(this.root, ":scope > [data-view]:not([hidden])").dataset.view as string;
  }

  /** Puts a sheet on show at once, with everything on it inked. */
  show(name: string): void {
    for (const sheet of this.root.querySelectorAll<HTMLElement>(":scope > [data-view]")) {
      sheet.hidden = sheet.dataset.view !== name;
      sheet.style.visibility = "";
    }
    ink(this.view(name));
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

  /** A folded paper leaves `from`, comes near and opens downwards. */
  async unfold(name: string, from: Place): Promise<void> {
    const behind = this.view(this.current);
    const sheet = this.view(name);
    sheet.hidden = false;
    ink(sheet);
    await Promise.all([
      this.#fold(sheet, from, false),
      behind === sheet ? undefined : move(behind, [THERE, BEHIND], TIMES.paperOpens, "inOut"),
    ]);
    this.show(name);
  }

  /** The paper on show folds up and goes to its place on another sheet. */
  async foldOnto(name: string, to: () => Place): Promise<void> {
    const sheet = this.view(this.current);
    const under = this.view(name);
    under.hidden = false;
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
    const flap = element(`flap-of-paper ${paper}`, face, element("back"));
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
    ]);
    whole.remove();
    sheet.style.visibility = "";
  }

  /** The paper turns over: 1 to its back, -1 to its front. What is drawn there is inked after. */
  async turnTo(name: string, direction: 1 | -1): Promise<void> {
    const from = this.view(this.current);
    const to = this.view(name);
    to.hidden = false;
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
    await move(
      card,
      [
        { transform: "none" },
        { transform: `scale(.86) rotateY(${-90 * direction}deg)` },
        { transform: `rotateY(${-180 * direction}deg)` },
      ],
      TIMES.paperTurns,
      "inOut",
    );
    from.hidden = true;
    from.style.visibility = to.style.visibility = "";
    turning.remove();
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
    find(sheet, "[data-scroll]").scrollTop = 0;
    const inking = this.#drawings(sheet).map((draw) => run(draw, 420, 200));
    await Promise.all([
      ...inking,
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

  /** A blank sheet comes up over whatever is there. */
  async freshSheet(name: string): Promise<void> {
    const old = this.view(this.current);
    const sheet = this.view(name);
    if (old === sheet) return;
    sheet.hidden = false;
    sheet.style.zIndex = "1";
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
    sheet.hidden = false;
    const headline = find(sheet, "[data-headline]");
    await Promise.all([
      move(old, [THERE, { transform: "scale(.94)", opacity: 0.35 }], TIMES.storyOpens, "inOut"),
      ...[...sheet.querySelectorAll("[data-beside]")].map((part, i) =>
        move(
          part,
          [
            { opacity: 0, transform: "translateY(16px)" },
            { opacity: 1, transform: "none" },
          ],
          240,
          "out",
          220 + i * 30,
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
    const page = this.view(name);
    page.hidden = false;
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
            [{ opacity: 1 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }],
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

  /** The other theme spreads out from the moon in the picture. `change` sets it on the stage. */
  async spread(theme: "day" | "night", change: () => void): Promise<void> {
    const sheet = this.view(this.current);
    const stage = this.place(this.root);
    const moon = sheet.querySelector("canvas");
    const at = moon ? this.place(moon) : { x: 0, y: 0, width: stage.width, height: 120 };
    const x = at.x + at.width * 0.73;
    const y = at.y + at.height * 0.39;
    const far = Math.hypot(Math.max(x, stage.width - x), Math.max(y, stage.height - y));

    const copy = this.#copy(sheet);
    const over = element("over", copy.sheet);
    over.dataset.theme = theme;
    this.#air.append(over);
    this.#scrollAlike(sheet, copy.sheet);
    const drawn = sheet.querySelectorAll("canvas");
    copy.sheet.querySelectorAll("canvas").forEach((canvas, i) => drawingOf(canvas, drawn[i])?.(1));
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
   * them. A line can be read as soon as the roller has left it.
   */
  async read(name: string, ready: Promise<void>): Promise<void> {
    const sheet = this.view(name);
    this.show(name);
    const scroll = find(sheet, "[data-scroll]");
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
      const soon = isStill() ? await until() : await until(wait(TIMES.unseen));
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
      if (draw) await run(draw, 300, ms * share * 0.9);
    });
    body.style.clipPath = "";
    await Promise.all([
      ...drawings,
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
  async printThought(words: HTMLTextAreaElement, into: Element, taken: () => void): Promise<void> {
    const sheet = this.view(this.current);
    const at = this.place(sheet);
    const box = this.place(words);
    const icon = this.place(into);
    const height = Math.min(box.height, words.scrollHeight) + 40;
    const top = box.y - at.y - 24;
    const line = (className: string) => {
      const copy = document.createElement("p");
      copy.className = `written ${className}`;
      copy.textContent = words.value;
      copy.style.fontSize = getComputedStyle(words).fontSize;
      put(copy, { x: box.x - at.x, y: 24, width: box.width, height });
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
    await move(
      into,
      [{ transform: "none" }, { transform: "scale(1.35) rotate(-6deg)" }, { transform: "none" }],
      320,
      "snap",
    );
  }

  // ── Copies ───────────────────────────────────────────────────────────────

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
    copy.querySelectorAll("textarea").forEach((area, i) => (area.value = typed[i]?.value ?? ""));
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
