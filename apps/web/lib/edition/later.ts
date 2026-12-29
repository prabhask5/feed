// What the app does that is not needed to write (spec 23): it comes with the sheets.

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
