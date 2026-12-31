// The ways between the sheets of the app (spec 23): which movement leads from the one on show to another.
import type { Place as Spot, Stage } from "@feed/press";
import type { Place } from "./address";
import { tileOf } from "./later";

/** How something was asked for: see `By` in app.tsx. */
interface Way {
  from?: Element | Spot;
  hand?: number;
  direction?: 1 | -1;
  still?: boolean;
  tear?: boolean;
}
interface Tools {
  press: Stage;
  /** What is on the sheets. */
  shown: () => { paper?: { day: string }; told?: { row: { id: string } }; page?: string };
  today: string;
  measure: () => void;
  /** The papers have this day among those that are laid out. */
  reveal: (day: string) => void;
}
const find = (sheet: Element, what: string) => sheet.querySelector(what) as Element;
const spotOf = (press: Stage, from: Element | Spot): Spot =>
  from instanceof Element ? press.place(from) : from;

/** The movement from the sheet on show to another. `apply` puts on it what it shows. */
export async function travel(
  { press, shown, today, measure, reveal }: Tools,
  name: string,
  to: Place,
  { from, hand, direction, still, tear }: Way,
  apply: () => void,
): Promise<void> {
  const was = press.current;
  const wasDay = shown().paper?.day;
  if (was === name) {
    if (still || !press.root.isConnected) return (apply(), press.show(name));
    if (name === "paper") {
      const day = (to.view === "paper" && to.day) || today;
      if (day === wasDay) return apply();
      if (from instanceof Element) return press.bringUp(apply, from);
      // What a finger brings comes from the finger's side, and everything else from the left.
      return press.cover(name, apply, hand ? direction : -1, hand);
    }
    if (name === "back" && to.view === "back") {
      return press.cover(name, apply);
    }
    if (to.view === "settings" && to.page && to.page !== shown().page)
      return press.cover(name, apply);
    return apply();
  }
  if (was === "story" && tear) return press.tear(name, apply);
  // A sheet that was not in the page yet is put there first.
  apply();
  if (name === "papers") measure();
  // Laying it out is one piece of work and moving it another: the page breathes between them.
  await new Promise((done) => setTimeout(done));
  if (still) return press.show(name);
  // Out of the squares of the lock, whatever it is. (Beside it the blank page opens, too.)
  if (was === "lock" && from) return press.unfold(name, spotOf(press, from));
  if (name === "story") {
    if (from instanceof Element) return press.openStory("story", from);
    return press.cover("story");
  }
  if (was === "story") {
    const id = shown().told?.row.id ?? "";
    if (name === "paper" || name === "papers")
      return press.closeStory(name, () =>
        press.view(name).querySelector(`[data-story="${CSS.escape(id)}"]`),
      );
  }
  if (name === "paper") {
    if (was === "write")
      return press.unfold("paper", press.place(find(press.view("write"), "[data-paper-icon]")));
    if (was === "papers") {
      const day = shown().paper?.day ?? "";
      const tile =
        from instanceof Element && from.matches("[data-day]")
          ? from
          : tileOf(press.view("papers"), day);
      if (!tile) return press.cover("paper");
      return press.unfold("paper", press.place(tile));
    }
    if (was === "back") return press.turnTo("paper", -1);
    if (from) return press.unfold("paper", spotOf(press, from));
    return press.cover("paper");
  }
  if (name === "papers" && was === "paper") {
    const day = shown().paper?.day ?? "";
    reveal(day);
    const lies = press.view("papers").querySelector(`[data-day="${day}"]`);
    if (!lies) return press.cover("papers");
    return press.foldOnto("papers", () => press.place(tileOf(press.view("papers"), day) ?? lies));
  }
  if (name === "back" && was === "paper") return press.turnTo("back", 1);
  return press.cover(name);
}
