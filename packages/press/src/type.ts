// Small type that changes where it stands: a line set letter by letter, a number that rolls.
import { headlineSize } from "@feed/shared/edition/headline";
import { move, moveAway, TIMES } from "./motion.ts";

const letterOf = (text: string): HTMLSpanElement => {
  const letter = document.createElement("span");
  letter.className = "letter";
  letter.textContent = text;
  return letter;
};

/** Sets a line of small type in place of the one that is there. */
export async function typeset(line: HTMLElement, text: string): Promise<void> {
  if (line.textContent === text) return;
  const letters = [...text].map(letterOf);
  line.replaceChildren(...letters);
  await Promise.all(
    letters.map((letter, i) =>
      move(
        letter,
        [
          { opacity: 0, transform: "translateY(5px)" },
          { opacity: 1, transform: "none" },
        ],
        90,
        "out",
        i * 9,
      ),
    ),
  );
  // One piece of text again, for whoever reads it aloud, unless another line has been set since.
  if (letters[0]?.parentNode === line) line.replaceChildren(text);
}

/** Rolls a number over to the next. */
export async function roll(wheel: HTMLElement, to: string): Promise<void> {
  // (While it rolls it has two on it, and the first is the one that is coming.)
  const from = (wheel.firstElementChild ?? wheel).textContent;
  if (from === to) return;
  const faces = [to, from].map(letterOf);
  for (const face of faces) face.className = "face-of-wheel";
  wheel.replaceChildren(...faces);
  await Promise.all(
    faces.map((face) =>
      move(face, [{ transform: "translateY(-1.4em)" }, { transform: "none" }], 300, "snap"),
    ),
  );
  if (faces[0]?.parentNode === wheel) wheel.replaceChildren(to);
}

/** Sets what is being written at the size its length asks for. The change of size is seen. */
export function fitHeadline(words: HTMLTextAreaElement): void {
  const was = parseFloat(getComputedStyle(words).fontSize);
  // An empty page asks its question at the size of a usual thought.
  const size = headlineSize(words.value.length || 50);
  if (size === was) return;
  words.style.fontSize = `${size}px`;
  void move(words, [{ transform: `scale(${was / size})` }, { transform: "none" }], TIMES.headline);
}

/** The double rule is the wire: a pulse of ink runs along it for each thought that is sent. */
export async function pulse(rule: Element, times = 1): Promise<void> {
  const ink = document.createElement("i");
  rule.append(ink);
  for (let i = 0; i < times; i++)
    await move(
      ink,
      [
        { transform: "translateX(-120px)" },
        { transform: `translateX(${rule.clientWidth + 10}px)` },
      ],
      TIMES.pulse,
      "inOut",
    );
  ink.remove();
}

/** What the app says by itself comes up from the foot of the page, and sinks a little to go. */
export const slipIn = (slip: Element): Promise<void> =>
  move(
    slip,
    [
      { transform: "translateY(36px)", opacity: 0 },
      { transform: "none", opacity: 1 },
    ],
    TIMES.slip,
    "rise",
  );

export const slipOut = (slip: Element): Promise<void> =>
  moveAway(
    slip,
    [
      { transform: "none", opacity: 1 },
      { transform: "translateY(20px)", opacity: 0 },
    ],
    180,
    "fall",
  );
/** The small sign comes out of the box that folds up into it. */
export const signIn = (sign: Element): Promise<void> =>
  move(
    sign,
    [
      { transform: "scale(2.2, 1.5)", opacity: 0 },
      { transform: "none", opacity: 1 },
    ],
    360,
    "inOut",
  );

/**
 * The clues of the back page are solved, one soon after another: their letters drop into their
 * boxes, and then what is noted beside them. Until then they are `data-unsolved`.
 */
export async function solveAll(sheet: HTMLElement): Promise<void> {
  if (sheet.dataset.unsolved === undefined) return;
  const solved = [...sheet.querySelectorAll(".clue")].map((clue, i) =>
    solve([...clue.querySelectorAll(".boxes b")], clue.querySelector("em"), i * 190),
  );
  delete sheet.dataset.unsolved;
  await Promise.all(solved);
}

async function solve(
  letters: readonly Element[],
  note: Element | null,
  after: number,
): Promise<void> {
  await Promise.all([
    ...letters.map((letter, i) =>
      move(
        letter,
        [
          // Lead type: it drops, gives by a hair, and stands.
          { opacity: 0, transform: "translateY(-26px)" },
          { opacity: 1, transform: "translateY(1px) scaleY(.86)", offset: 0.7 },
          { opacity: 1, transform: "none" },
        ],
        330,
        "fall",
        after + i * 48,
      ),
    ),
    note &&
      move(
        note,
        [
          { opacity: 0, transform: "translateX(-8px)" },
          { opacity: 1, transform: "none" },
        ],
        240,
        "out",
        after + letters.length * 48,
      ),
  ]);
}

/** Results rise in, one after another. */
export const riseIn = (lines: readonly Element[]): Promise<unknown> =>
  Promise.all(
    lines.slice(0, 8).map((line, i) =>
      move(
        line,
        [
          { opacity: 0, transform: "translateY(10px)" },
          { opacity: 1, transform: "none" },
        ],
        200,
        "out",
        i * 28,
      ),
    ),
  );

const SHAKES = {
  /** There is nothing to print. */
  slight: { ms: 260, by: [0, -7, 6, -3, 0] },
  /** That was not it. */
  firm: { ms: 340, by: [0, -11, 9, -6, 3, 0] },
};
/** No: a shake of the head. */
export const shake = (thing: Element, how: keyof typeof SHAKES = "slight"): Promise<void> =>
  move(
    thing,
    SHAKES[how].by.map((x) => ({ transform: `translateX(${x}px)` })),
    SHAKES[how].ms,
    "steady",
  );

/** Squares turn away, one after another: the passcode was right. */
export const turnAway = (squares: readonly Element[]): Promise<unknown> =>
  Promise.all(
    squares.map((square, i) =>
      moveAway(
        square,
        [{ transform: "none" }, { transform: "rotateX(90deg)" }],
        130,
        "fall",
        i * 22,
      ),
    ),
  );

/** A step has passed: its mark comes down on it. */
export const stamp = (mark: Element, line: Element): Promise<unknown> =>
  Promise.all([
    move(
      mark,
      [
        { transform: "scale(2.4)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      200,
    ),
    move(line, [{ transform: "translateX(5px)" }, { transform: "none" }], 200),
  ]);
