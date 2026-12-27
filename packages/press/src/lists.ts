// What arrives on a page that is there already: the lines of a list the server knows, a coupon in
// place of the form it was asked for with, and the squares of a passcode turning over.
import { move, moveAway } from "./motion.ts";

/** What stands after something on its page, all the way down. */
const below = (of: Element): Element[] => {
  const after: Element[] = [];
  for (let next = of.nextElementSibling; next; next = next.nextElementSibling) after.push(next);
  return after;
};

/**
 * Changes something, and lets what stands under it go to its new place instead of jumping there.
 * `of` is asked for again after the change: it may be another element by then.
 */
async function makingRoom(of: () => Element, change: () => void, ms: number): Promise<void> {
  const foot = () => of().getBoundingClientRect().bottom;
  const before = foot();
  change();
  const by = before - foot();
  if (Math.abs(by) < 1) return;
  await Promise.all(
    below(of()).map((each) =>
      move(each, [{ transform: `translateY(${by}px)` }, { transform: "none" }], ms, "inOut"),
    ),
  );
}

/** The parts of a page that keep their places by themselves: its paragraphs, and the lines of its lists. */
const parts = (body: Element): HTMLElement[] =>
  [...body.children].flatMap((each) =>
    each.matches(".list,.versions")
      ? [...each.children]
      : each.matches(".lines")
        ? [...each.querySelectorAll(".list > li")]
        : [each],
  ) as HTMLElement[];
/** Far enough out of sight that nobody sees it go or come. */
const isNear = (top: number) => top > -200 && top < innerHeight + 200;

/**
 * Changes something on a page. What goes fades where it was, what comes is inked where it stands, and
 * what stays goes from its old place to its new one.
 */
export async function resettle(body: HTMLElement, change: () => void): Promise<void> {
  const was = new Map(
    parts(body).map((each) => [
      each,
      { at: each.getBoundingClientRect(), list: each.parentElement },
    ]),
  );
  const from = body.getBoundingClientRect();
  change();
  const by = from.top - body.getBoundingClientRect().top;
  const now = parts(body);
  // What comes where something goes waits for it to be gone.
  const wait = [...was].some(([each, { at }]) => !each.isConnected && isNear(at.top)) ? 130 : 60;
  await Promise.all([
    ...now.map((each) => {
      const [before, after] = [was.get(each)?.at, each.getBoundingClientRect()];
      if (!isNear(after.top)) return undefined;
      if (!before) return move(each, [{ opacity: 0 }, { opacity: 1 }], 240, "inOut", wait);
      const up = before.top - after.top;
      return Math.abs(up) < 1
        ? undefined
        : move(each, [{ transform: `translateY(${up}px)` }, { transform: "none" }], 260, "inOut");
    }),
    ...[...was].map(async ([each, { at, list }]) => {
      if (each.isConnected || !isNear(at.top)) return;
      // A line of a list keeps the look it has from being in one.
      const going = list && list !== body ? (list.cloneNode() as HTMLElement) : each;
      if (going !== each) going.append(each);
      going.classList.add("going");
      going.inert = true;
      going.ariaHidden = "true";
      Object.assign(going.style, {
        top: `${at.top - from.top + by}px`,
        left: `${at.left - from.left}px`,
        width: `${at.width}px`,
      });
      body.append(going);
      await move(going, [{ opacity: 1 }, { opacity: 0 }], 150, "inOut");
      going.remove();
    }),
  ]);
}

/**
 * The lines of a list whose words are still on their way, pressed into the paper without ink: a
 * bar for each name, each line under a name and each button. They are laid out by lines of their
 * own shape, which cannot be seen.
 */
export function pressLines(list: HTMLElement): HTMLElement {
  const blind = document.createElement("div");
  blind.className = "blind";
  const from = list.getBoundingClientRect();
  [...list.children].forEach((line, i) => {
    for (const part of line.querySelectorAll("span,small,button")) {
      const button = part.tagName === "BUTTON";
      const words = document.createRange();
      words.selectNodeContents(part.tagName === "SPAN" ? (part.firstChild as Node) : part);
      const at = (button ? part : words).getBoundingClientRect();
      const height = button ? at.height : at.height * 0.56;
      const bar = document.createElement("i");
      bar.dataset.line = String(i);
      Object.assign(bar.style, {
        left: `${at.left - from.left}px`,
        top: `${at.top - from.top + (at.height - height) / 2}px`,
        width: `${at.width}px`,
        height: `${height}px`,
        ...(button ? { borderRadius: "8px" } : {}),
      });
      blind.append(bar);
    }
  });
  return blind;
}

/** The words are there: each line is printed over its own shape, from the top. */
export async function printLines(
  list: HTMLElement,
  blind: HTMLElement,
  change: () => void,
): Promise<void> {
  const room = makingRoom(() => list.parentElement as Element, change, 280);
  await Promise.all([
    room,
    ...[...list.children].flatMap((line, i) =>
      [...line.children].map((part) =>
        move(
          part,
          [{ clipPath: "inset(0px 0px 100% 0px)" }, { clipPath: "inset(0px 0px 0px 0px)" }],
          280,
          "inOut",
          i * 80,
        ),
      ),
    ),
    ...[...blind.children].map(async (bar) => {
      await move(
        bar,
        [{ opacity: 1 }, { opacity: 0 }],
        220,
        "inOut",
        Number((bar as HTMLElement).dataset.line) * 80 + 40,
      );
      // At once: a movement leaves nothing behind, and the shape would be back until the last was gone.
      bar.remove();
    }),
  ]);
  blind.remove();
}

/**
 * A form becomes the coupon it was filled in for: the coupon is printed from the top as the form is
 * covered, and what stands under them makes room. `change` puts the coupon where the form was.
 */
export async function cutOut(
  form: HTMLElement,
  change: () => void,
  coupon: () => HTMLElement,
): Promise<void> {
  const old = form.cloneNode(true) as HTMLElement;
  form.querySelectorAll("input").forEach((input, i) => {
    (old.querySelectorAll("input")[i] as HTMLInputElement).value = input.value;
  });
  const high = form.offsetHeight;
  change();
  const made = coupon();
  Object.assign(old.style, { top: `${made.offsetTop}px`, width: `${made.offsetWidth}px` });
  old.classList.add("leaving");
  old.inert = true;
  const by = made.offsetHeight - high;
  const after = below(made);
  made.after(old);
  await Promise.all([
    ...after.map((each) =>
      move(each, [{ transform: `translateY(${-by}px)` }, { transform: "none" }], 360, "inOut"),
    ),
    move(
      made,
      [{ clipPath: "inset(-14px 0px 100% 0px)" }, { clipPath: "inset(-14px 0px 0px 0px)" }],
      420,
      "inOut",
    ),
    move(
      old,
      [
        { clipPath: "inset(0px 0px 0px 0px round 10px)" },
        { clipPath: `inset(${made.offsetHeight}px 0px 0px 0px round 0px)` },
      ],
      420,
      "inOut",
    ).then(() => old.remove()),
  ]);
}

/** Squares turn away one after another, `change` puts others in their place, and those turn in. */
export async function turnOver(squares: () => HTMLElement[], change: () => void): Promise<void> {
  await Promise.all(
    squares().map((square, i) =>
      moveAway(
        square,
        [{ transform: "none" }, { transform: "rotateX(90deg)" }],
        130,
        "fall",
        i * 18,
      ),
    ),
  );
  change();
  await Promise.all(squares().map((square, i) => turnIn(square, i * 18)));
}
/** One more square. */
export const turnIn = (square: Element, delay = 0): Promise<void> =>
  move(square, [{ transform: "rotateX(-90deg)" }, { transform: "none" }], 170, "out", delay);
