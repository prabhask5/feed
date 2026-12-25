// The wire room (spec 24): what comes in is printed on a tape and drawn as a column, and what was
// there makes room for it.
import { move } from "./motion.ts";

/** New lines are fed out at the head of a tape: the rest goes down by as much, and they are printed. */
export async function feedOut(tape: Element, many: number): Promise<void> {
  const lines = [...tape.children] as HTMLElement[];
  const fresh = lines.slice(0, many);
  const down = fresh.reduce((sum, line) => sum + line.offsetHeight, 0);
  if (down === 0) return;
  await Promise.all([
    // (What is far down is not seen, and is only there.)
    ...lines
      .slice(0, 24)
      .map((line) =>
        move(line, [{ transform: `translateY(${-down}px)` }, { transform: "none" }], 260, "cover"),
      ),
    ...fresh.map((line) =>
      move(
        line.firstElementChild as Element,
        [{ clipPath: "inset(0px 100% 0px 0px)" }, { clipPath: "inset(0px 0px 0px 0px)" }],
        320,
        "inOut",
        120,
      ),
    ),
  ]);
}

/** New columns come in from the right and grow; the older ones go along to the left. */
export async function feedIn(columns: Element, many: number): Promise<void> {
  const all = [...columns.children] as HTMLElement[];
  const [last, before] = [all.at(-1), all.at(-2)];
  if (!last || many === 0) return;
  const step = before ? last.offsetLeft - before.offsetLeft : last.offsetWidth;
  await Promise.all([
    ...all
      .slice(0, -many)
      .map((column) =>
        move(
          column,
          [{ transform: `translateX(${step * many}px)` }, { transform: "none" }],
          260,
          "cover",
        ),
      ),
    ...all.slice(-many).map((column, i) => grow(column, 60 + i * 30)),
  ]);
}

/** A column grows from its foot. */
export const grow = (column: Element, after = 0): Promise<void> =>
  move(column, [{ transform: "scaleY(0)" }, { transform: "none" }], 300, "snap", after);
