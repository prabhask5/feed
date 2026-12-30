// What the app does that is not needed to write (spec 23): it comes with the sheets.

import type { Place } from "@/lib/edition/address";

interface Goes {
  write: () => void;
  paper: () => void;
  papers: () => void;
  back: () => void;
  /** The papers, with the cursor where a story is looked for. */
  find: () => void;
  /** Out of what was opened, where something was. */
  leave: () => void;
  pass: (direction: 1 | -1) => void;
}

/** The keys that go somewhere, on a computer. Does what a key that was pressed is for, if it is for anything. */
export function shortcut(event: KeyboardEvent, goes: Goes): void {
  if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
  const target = event.target as Element;
  if (target.closest("input,textarea,select")) {
    if (event.key === "Escape") (target as HTMLElement).blur();
    return;
  }
  // (Not out of a correction, whose words would be let go of: that has a key of its own.)
  if (document.querySelector('[data-view="story"]:not([hidden]) textarea')) return;
  const acts: Record<string, () => void> = {
    n: goes.write,
    t: goes.paper,
    p: goes.papers,
    b: goes.back,
    "/": goes.find,
    Escape: goes.leave,
    ArrowLeft: () => goes.pass(-1),
    ArrowRight: () => goes.pass(1),
  };
  const act = acts[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (!act) return;
  event.preventDefault();
  act();
}

/** How many papers lie side by side: asked of the sheet, which is shown for the moment of asking. */
export function howManyAcross(sheet: HTMLElement, isWide: boolean): number {
  const was = sheet.hidden;
  sheet.hidden = false;
  const box = sheet.querySelector<HTMLElement>("[data-body]") as HTMLElement;
  const style = getComputedStyle(box);
  const room = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  sheet.hidden = was;
  return Math.max(1, Math.floor((room + 12) / ((isWide ? 112 : 98) + 12)));
}

/** What the way back from a story is called. */
export const backWords = (from: Place, today: string, isWide: boolean): string =>
  from.view === "papers"
    ? "Papers"
    : from.view === "write" && !isWide
      ? "Write"
      : from.view === "paper" && from.day && from.day !== today
        ? "The paper"
        : "Today";

/** Where a day lies among the papers, brought into sight if it is not. */
export function tileOf(sheet: HTMLElement, day: string): HTMLElement | null {
  const tile = sheet.querySelector<HTMLElement>(`[data-day="${day}"]`);
  const scroll = sheet.querySelector("[data-scroll]") as Element;
  if (!tile) return null;
  const [box, seen] = [tile.getBoundingClientRect(), scroll.getBoundingClientRect()];
  if (box.top < seen.top || box.bottom > seen.bottom - 100)
    scroll.scrollTop += box.top - seen.top - seen.height / 3;
  return tile;
}

/** The second press of a double one comes within this. */
const TWICE_MS = 350;
const NEAR_PX = 24;
/**
 * The second press of a double one is for what was pressed first. Where something else is by then, it
 * does nothing: it was not meant for that.
 */
export function pressedOnce(on: HTMLElement): void {
  const keyAt = (event: MouseEvent) =>
    (event.target as Element).closest("button, a, label, summary") ?? (event.target as Element);
  let last: { at: number; x: number; y: number; key: Element } | undefined;
  const isStray = (event: MouseEvent) => {
    if (!last || event.timeStamp - last.at > TWICE_MS) return false;
    if (Math.hypot(event.clientX - last.x, event.clientY - last.y) > NEAR_PX) return false;
    return keyAt(event) !== last.key;
  };
  const look = (event: MouseEvent) => {
    // (What is pressed with the keyboard has no place, and no second press that went astray.)
    if (event.detail === 0) return;
    if (isStray(event)) {
      event.preventDefault();
      event.stopPropagation();
    } else if (event.type === "click") {
      const key = keyAt(event);
      last = key.matches("button, a, summary")
        ? { at: event.timeStamp, x: event.clientX, y: event.clientY, key }
        : undefined;
    }
  };
  // Whoever has written something since has seen what is there.
  on.addEventListener("input", () => (last = undefined), true);
  // (The cursor stays in the field that has just been given it.)
  on.addEventListener("mousedown", look, true);
  on.addEventListener("click", look, true);
}
