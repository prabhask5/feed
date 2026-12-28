// The hand of a journey (spec 18): it moves to what it presses, writes letter by letter and pushes
// the paper, where it can be seen. What it presses is the app's own, and does what it does.
import { setPace } from "@feed/press";
import { isRushed } from "@/lib/demo/clock";

/** How slow a journey goes: 1 as it is meant, less in a test, and next to nothing on a jump. */
export const quick = () =>
  isRushed() ? 0.01 : Number(sessionStorage.getItem("fd-demo-quick") ?? 0) || 1;
/** The journey was stopped: what its hand was in the middle of is not gone on with. */
let isGone = false;
const tick = (ms = 40) => new Promise<void>((done) => setTimeout(() => !isGone && done(), ms));
/** Waits, as long as a person would. */
export const rest = (ms: number) => tick(ms * quick());
export const isWide = () => matchMedia("(min-width: 900px)").matches;

// ── Finding things ───────────────────────────────────────────────────────────

const seen = (each: Element) => each.checkVisibility() && !each.closest(".air");
async function until<T>(find: () => T | undefined | false, what: string, seconds = 10): Promise<T> {
  // (On a jump a tick is a tenth as long, and what is waited for is really worked out.)
  for (let i = 0; i < seconds * 25; i += isRushed() ? 0.1 : 1) {
    const found = find();
    if (found) return found;
    await tick();
  }
  throw new Error(`There is no ${what}.`);
}
export const all = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].filter(seen);
/** Waits for something to be on the page. */
export const there = <T extends HTMLElement = HTMLElement>(selector: string, nth = 0) =>
  until(() => all(selector)[nth] as T | undefined, selector);
/** Whether something comes to be on the page, for what may as well not. */
export const comes = (selector: string) =>
  until(() => all(selector).length > 0, selector, 1).catch(() => false);
/** Waits for something to have gone. */
export const gone = (selector: string) =>
  until(() => all(selector).length === 0, `end of ${selector}`, 40);
/** Waits for words to be on the page. (On a jump they may have come and gone already.) */
export const says = (words: string) =>
  until(
    () => all(".stage *").some((each) => each.textContent.includes(words)),
    words,
    isRushed() ? 0.5 : 10,
  ).catch((error: unknown) => {
    if (!isRushed()) throw error;
  });
/** The key, switch or row of that name. */
export const named = (name: string, within = "") =>
  until(
    () =>
      all(`${within} :is(button, a.key, [role="switch"], summary)`).find(
        (each) =>
          (each.getAttribute("aria-label") ?? each.textContent).trim().startsWith(name) &&
          !(each as HTMLButtonElement).disabled,
      ),
    `key "${name}"`,
  );

/** Everything has arrived, and nothing is on its way. */
export async function settled(): Promise<void> {
  let calm = 0;
  for (let i = 0; i < 400 && calm < 3; i++) {
    const moving =
      document.querySelector(".stage > .air > *") !== null ||
      // (A paper that is not read yet is drawn as it probably is, with stories that are none.)
      all('[data-story^="guess"]').length > 0 ||
      document.getAnimations().some((each) => {
        const target = (each.effect as KeyframeEffect | null)?.target;
        return (
          each.playState === "running" &&
          each.effect?.getComputedTiming().iterations !== Infinity &&
          // (The colour of the desk takes its time under the sheet of a jump, and nobody waits for it.)
          !(isRushed() && target === document.body) &&
          // (The press runs for as long as there is something to print.)
          !target?.closest("[data-journey], .first-sheet")
        );
      });
    calm = moving ? 0 : calm + 1;
    await tick(50);
  }
}

// ── The finger ───────────────────────────────────────────────────────────────

let finger: HTMLElement | undefined;
/** Where the finger and the played keyboard are. What sticks out of it makes no page longer: Safari
 *  would move the page up by as much, and leave it there. */
function layer(): HTMLElement {
  const there = document.querySelector<HTMLElement>(".demo-hand");
  if (there) return there;
  const made = document.createElement("div");
  made.className = "demo-hand";
  document.body.append(made);
  return made;
}
let at = { x: innerWidth * 0.7, y: innerHeight + 60 };
const put = (x: number, y: number) => `translate(${x}px,${y}px)`;
const ease = (part: number) => (part < 0.5 ? 2 * part * part : 1 - (2 - 2 * part) ** 2 / 2);
/** Something that goes from 0 to 1, frame by frame. */
const over = (ms: number, step: (part: number) => void) =>
  new Promise<void>((done) => {
    if (isRushed()) return done(step(1));
    const start = performance.now();
    const frame = () => {
      if (isGone) return;
      const part = Math.min(1, (performance.now() - start) / Math.max(1, ms * quick()));
      step(part);
      if (part < 1) requestAnimationFrame(frame);
      else done();
    };
    frame();
  });
function takeFinger(): HTMLElement {
  if (finger?.isConnected) return finger;
  finger = document.createElement("div");
  finger.className = "demo-finger";
  finger.dataset.journey = "";
  finger.style.transform = put(at.x, at.y);
  layer().append(finger);
  return finger;
}
async function moveTo(x: number, y: number): Promise<void> {
  const dot = takeFinger();
  const from = { ...at };
  const far = Math.hypot(x - from.x, y - from.y);
  dot.dataset.on = "";
  await over(Math.min(820, 320 + far * 0.8), (part) => {
    const now = ease(part);
    at = { x: from.x + (x - from.x) * now, y: from.y + (y - from.y) * now };
    dot.style.transform = put(at.x, at.y);
  });
}
/** The hand is taken away, so that what it did can be looked at. */
export function lift(): void {
  if (finger) delete finger.dataset.on;
}
export function noHand(): void {
  isGone = true;
  finger?.remove();
  finger = undefined;
  board?.remove();
  board = undefined;
}

/** Scrolls as a thumb does. */
export async function scrollTo(scroll: Element, top: number, ms = 1100): Promise<void> {
  const from = scroll.scrollTop;
  const to = Math.max(0, Math.min(top, scroll.scrollHeight - scroll.clientHeight));
  if (Math.abs(to - from) < 2) return;
  await over(ms, (part) => (scroll.scrollTop = from + (to - from) * ease(part)));
}
/** Scrolls until something stands in the middle of the page, if it is not to be seen already. */
export async function reach(element: Element): Promise<void> {
  const scroll = element.closest("[data-scroll]");
  if (!scroll || element.closest(".bar")) return;
  // (What is tall is pressed near its head, and need not be all in sight.)
  const [box, room] = [element.getBoundingClientRect(), scroll.getBoundingClientRect()];
  const foot = Math.min(box.bottom, box.top + 120);
  if (box.top > room.top + 130 && foot < room.bottom - 110) return;
  const middle = room.top + room.height * 0.5;
  await scrollTo(scroll, scroll.scrollTop + (box.top + foot) / 2 - middle, 900);
}

/** Moves to something and presses it. */
export async function press(
  target: string | HTMLElement,
  spot?: { x: number; y: number },
): Promise<void> {
  const found = typeof target === "string" ? await there(target) : target;
  await settled();
  // (What stood there while it was being read may be another one by now.)
  const element = typeof target === "string" ? await there(target) : found;
  await reach(element);
  const box = element.getBoundingClientRect();
  const [x, y] = spot
    ? [box.left + spot.x, box.top + spot.y]
    : [box.left + box.width / 2, box.top + Math.min(box.height / 2, 60)];
  await moveTo(x, y);
  const dot = takeFinger();
  dot.dataset.down = "";
  await rest(190);
  if (spot)
    element.dispatchEvent(
      new MouseEvent("click", { bubbles: true, detail: 1, clientX: x, clientY: y }),
    );
  else element.click();
  await rest(130);
  delete dot.dataset.down;
  await rest(120);
  lift();
}
export const key = async (name: string, within?: string) => press(await named(name, within));

/** Pushes the paper: the app reads a touch, and is told of one. */
export async function push(by: { x?: number; y?: number }, sheet = "paper"): Promise<void> {
  const target = await there(`.stage > [data-view="${sheet}"]`);
  await settled();
  const [x, y] = [by.x ?? 0, by.y ?? 0];
  const from = { x: innerWidth / 2 - x / 2, y: innerHeight * (y ? 0.36 : 0.55) };
  await moveTo(from.x, from.y);
  const dot = takeFinger();
  dot.dataset.down = "";
  await rest(160);
  const touch = (kind: string, part: number) => {
    at = { x: from.x + x * part, y: from.y + y * part };
    const event = new Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", {
      value: kind === "touchend" ? [] : [{ clientX: at.x, clientY: at.y }],
    });
    target.dispatchEvent(event);
    dot.style.transform = put(at.x, at.y);
  };
  touch("touchstart", 0);
  await over(430, (part) => part > 0 && touch("touchmove", ease(part)));
  touch("touchend", 1);
  delete dot.dataset.down;
  await rest(120);
  lift();
}

// ── Writing ──────────────────────────────────────────────────────────────────

/** A keyboard's worth of keys with nothing on them: how the page looks with one up is seen too. */
let board: HTMLElement | undefined;
const ROWS = [10, 9, 9, 3];
const TALL = 397;
/** The app asks this how much of the page can be seen. */
function covers(px: number): void {
  const view = window.visualViewport as VisualViewport;
  if (px > 0)
    Object.defineProperty(view, "height", { value: innerHeight - px, configurable: true });
  else delete (view as unknown as { height?: number }).height;
  view.dispatchEvent(new Event("resize"));
}
async function boardUp(): Promise<void> {
  const real = innerHeight - (window.visualViewport?.height ?? innerHeight);
  if (isWide() || board?.isConnected || real > 100) return;
  board = document.createElement("div");
  board.className = "demo-board";
  board.dataset.journey = "";
  board.ariaHidden = "true";
  for (const many of ROWS) {
    const row = document.createElement("div");
    for (let i = 0; i < many; i++) row.append(document.createElement("i"));
    board.append(row);
  }
  layer().append(board);
  covers(TALL);
  await rest(380);
}
export function boardDown(): void {
  const down = board;
  if (!down) return;
  board = undefined;
  down.dataset.down = "";
  covers(0);
  setTimeout(() => down.remove(), 320 * quick());
}
const inField = () =>
  document.activeElement?.matches("input:not([type=file],[role=switch]),textarea");
/** The keyboard goes when no field has the cursor any more. */
export function minding(): () => void {
  isGone = false;
  const look = () => setTimeout(() => !inField() && boardDown());
  document.addEventListener("focusout", look);
  // (Safari does not say that a field went out of the page with the cursor in it.)
  const watching = new MutationObserver(() => board && look());
  watching.observe(document.querySelector(".stage") as Element, { childList: true, subtree: true });
  return () => {
    watching.disconnect();
    document.removeEventListener("focusout", look);
    boardDown();
  };
}
function fill(into: HTMLInputElement | HTMLTextAreaElement, words: string): void {
  // (Past React, which would otherwise think that it had put them there itself.)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(into), "value")?.set?.call(into, words);
  into.dispatchEvent(new Event("input", { bubbles: true }));
  // Who types sees what they type: a browser scrolls to it for a person, and not for a script.
  into.scrollTop = into.scrollHeight;
}
/** Writes into a field, letter by letter, after what is in it already. */
export async function write(
  target: string | HTMLElement,
  words: string,
  { ms = 62, instead = false } = {},
): Promise<void> {
  const into = (typeof target === "string" ? await there(target) : target) as HTMLInputElement;
  if (document.activeElement !== into || (!board && !isWide())) {
    await press(into);
    into.focus({ preventScroll: true });
    await boardUp();
    if (!into.matches(".blank textarea")) await reach(into);
  }
  let has = instead ? "" : into.value;
  if (instead) {
    fill(into, "");
    await rest(200);
  }
  const keys = [...(board?.querySelectorAll("i") ?? [])];
  if (isRushed()) {
    fill(into, has + words);
    // (The cursor is taken out of a field at once then, for the phone's keyboard: it is left now.)
    if (document.activeElement !== into)
      into.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    return rest(350);
  }
  for (const letter of words) {
    has += letter;
    fill(into, has);
    const on = letter === " " ? keys[29] : keys[(letter.toLowerCase().charCodeAt(0) * 7) % 26];
    if (on) {
      on.dataset.on = "";
      setTimeout(() => delete on.dataset.on, 90 * quick());
    }
    await rest(/[.,?!]/.test(letter) ? ms * 4 : letter === " " ? ms * 1.4 : ms);
  }
  await rest(350);
}
/** Types a passcode on the squares' own keys. */
export async function code(digits: string, on: string): Promise<void> {
  await there(`${on} .keys:not([data-resting])`);
  await settled();
  for (const digit of digits) {
    const at = all(`${on} .keys button`).find((each) => each.textContent.trim() === digit);
    if (!at) throw new Error(`There is no ${digit} to press.`);
    const box = at.getBoundingClientRect();
    await quickly(box.left + box.width / 2, box.top + box.height / 2);
    const dot = takeFinger();
    dot.dataset.down = "";
    at.click();
    await rest(90);
    delete dot.dataset.down;
  }
  lift();
}
async function quickly(x: number, y: number): Promise<void> {
  const dot = takeFinger();
  const from = { ...at };
  dot.dataset.on = "";
  await over(from.x === x && from.y === y ? 60 : 210, (part) => {
    const now = ease(part);
    at = { x: from.x + (x - from.x) * now, y: from.y + (y - from.y) * now };
    dot.style.transform = put(at.x, at.y);
  });
}
/** Chooses from a list: the phone's own list is the phone's, and is not shown. */
export async function choose(target: string, value: string, nth = 0): Promise<void> {
  const list = (await there(target, nth)) as unknown as HTMLSelectElement;
  await reach(list);
  const box = list.getBoundingClientRect();
  await moveTo(box.left + box.width / 2, box.top + box.height / 2);
  await rest(260);
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(list, value);
  list.dispatchEvent(new Event("change", { bubbles: true }));
  await rest(200);
  lift();
}

/** Movements go at the pace of the journey. */
export const paced = () => setPace(quick());
