// Small type that changes where it stands: a line set letter by letter, a number that rolls.
import { headlineSize } from "./headline.ts";
import { move, TIMES } from "./motion.ts";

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
  const from = wheel.textContent;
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
