// What a hand does to a paper: pushed aside it gives way to another day, pulled down it gives
// way to a fresh sheet. The paper follows the finger; what it leads to is asked for only when
// the finger lets go far or fast enough. Until then the sheet of that day lies against it, blank.
import { isStill, move } from "./motion.ts";

export interface Hands {
  /** The class of the paper that comes from that side: 1 the next day (pushed left), -1 the one before. */
  beside: (direction: 1 | -1) => string | undefined;
  /** `from`: how far the paper has already been moved. Over when the other one is there. */
  onPass: (direction: 1 | -1, from: number) => Promise<unknown>;
  onPull: () => void;
}

/** A touch that starts this near the left edge is the phone's own way back. */
const EDGE = 26;
/** Far enough to mean it, or fast enough (points in a millisecond). */
const FAR = 72;
const FAST = 0.5;
const PULLED = 96;
/** Between two papers, as when one covers the other (`Stage.cover`). */
const GAP = 30;

export function takesHands(sheet: HTMLElement, hands: Hands): () => void {
  const scroll = sheet.querySelector<HTMLElement>("[data-scroll]") ?? sheet;
  let start: { x: number; y: number; at: number } | undefined;
  let way: "side" | "down" | "none" | undefined;
  let by = 0;

  let next: { paper: string; side: 1 | -1; sheet: HTMLElement } | undefined;

  const put = (x: number, y: number) => {
    sheet.style.transform = x || y ? `translate(${x}px,${y}px)` : "";
  };
  const away = (side: 1 | -1, x: number) => `translateX(${side * (sheet.offsetWidth + GAP) + x}px)`;
  /** The sheet that lies against this one, on the side that is being uncovered. */
  const lay = (side: 1 | -1, x: number) => {
    // (Beside the blank page there is no room for one.)
    const paper = sheet.offsetLeft === 0 ? hands.beside(side) : undefined;
    if (next?.paper !== paper || next?.side !== side) {
      next?.sheet.remove();
      next = undefined;
      if (paper) {
        const blank = document.createElement("div");
        blank.className = `next-sheet ${paper}`;
        sheet.after(blank);
        next = { paper, side, sheet: blank };
      }
    }
    if (next) next.sheet.style.transform = away(side, x);
  };
  const letGo = () => {
    const at = sheet.style.transform;
    put(0, 0);
    if (at) void move(sheet, [{ transform: at }, { transform: "none" }], 240);
    const lying = next;
    next = undefined;
    if (!lying) return;
    const { side, sheet: blank } = lying;
    void move(
      blank,
      [{ transform: blank.style.transform }, { transform: away(side, 0) }],
      240,
    ).finally(() => blank.remove());
  };
  const onStart = (event: TouchEvent) => {
    const touch = event.touches[0];
    start =
      event.touches.length === 1 && touch && touch.clientX > EDGE
        ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp }
        : undefined;
    way = undefined;
    by = 0;
  };
  const onMove = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!start || !touch || way === "none") return;
    const x = touch.clientX - start.x;
    const y = touch.clientY - start.y;
    if (!way) {
      if (Math.hypot(x, y) < 10) return;
      way =
        Math.abs(x) > Math.abs(y) * 1.4 ? "side" : y > 0 && scroll.scrollTop <= 0 ? "down" : "none";
      if (way === "none") return;
    }
    // The page is not scrolled by a finger that is moving the paper.
    event.preventDefault();
    if (way === "side") {
      const side = x < 0 ? 1 : -1;
      by = hands.beside(side) ? x : x * 0.25;
      put(by, 0);
      lay(side, by);
    } else {
      by = Math.max(0, y);
      put(0, by * 0.45);
    }
  };
  const onEnd = (event: TouchEvent) => {
    if (!start || !way || way === "none") return;
    const speed = Math.abs(by) / Math.max(1, event.timeStamp - start.at);
    const direction = by < 0 ? 1 : -1;
    const meant = Math.abs(by) > FAR || (speed > FAST && Math.abs(by) > 24);
    start = undefined;
    if (event.type !== "touchcancel") {
      if (way === "side" && meant && hands.beside(direction)) {
        const blank = next?.sheet;
        next = undefined;
        // It stays where the finger left it until the real one comes from where the blank one lies.
        void hands.onPass(direction, isStill() ? 0 : by).finally(() => {
          put(0, 0);
          blank?.remove();
        });
        return;
      }
      if (way === "down" && by > PULLED) {
        letGo();
        return hands.onPull();
      }
    }
    letGo();
  };
  sheet.addEventListener("touchstart", onStart, { passive: true });
  sheet.addEventListener("touchmove", onMove, { passive: false });
  sheet.addEventListener("touchend", onEnd);
  sheet.addEventListener("touchcancel", onEnd);
  return () => {
    next?.sheet.remove();
    sheet.removeEventListener("touchstart", onStart);
    sheet.removeEventListener("touchmove", onMove);
    sheet.removeEventListener("touchend", onEnd);
    sheet.removeEventListener("touchcancel", onEnd);
  };
}
