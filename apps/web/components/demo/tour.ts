// "Play everything" (spec 18): all of Feed, one thing after another, for whoever only wants to look.
// What "Show me" has is in it, and also what one comes by just by looking around. A dot shows where
// a finger presses; what is pressed is the app's own, and does what it does.
import { journal, kick } from "@/lib/client/journal";
import { passcode } from "@/lib/demo/server";
import type { Place } from "@/lib/edition/address";
import { todayHere } from "@/lib/edition/today";
import { digits, fill, type Hands, newest, SCENES, settings, there } from "./scenes";

/** What a step of the tour has in its hands. */
export interface Guide extends Hands {
  /** What is done next leaves the page: the tour goes on, on the one after it. */
  leaves: () => void;
  /** The device is wide: the blank page lies beside the paper, and there is no finger. */
  wide: boolean;
}
export interface Step {
  /** Said at the head of the page while it plays. */
  name: string;
  /** What is done; or the scene of that name. */
  run?: (to: Guide) => unknown;
  scene?: string;
  /** What lies there when a scene begins, if it is not to be where the last one ended. */
  on?: Place;
  /** How long it is looked at when nothing moves any more. */
  hold?: number;
  /** Only a phone has it. */
  touch?: boolean;
  /** It does not need the ten years, nor the app in front. */
  anywhere?: boolean;
}

// ── A finger ─────────────────────────────────────────────────────────────────

const getPace = () => Number(document.documentElement.style.getPropertyValue("--pace") || 1);
/** Moves in slow motion are slow; waiting is not, and is short when the whole tour is. */
const quick = () => Math.min(1, getPace());
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms * quick()));

function dot(x: number, y: number): HTMLElement {
  const made = document.createElement("div");
  made.className = "demo-finger";
  made.style.left = `${x}px`;
  made.style.top = `${y}px`;
  document.querySelector(".demo-slip")?.parentElement?.append(made);
  return made;
}
/** Presses something, where it can be seen. */
async function press(target: string | HTMLElement, at?: { x: number; y: number }): Promise<void> {
  const element = typeof target === "string" ? await there<HTMLElement>(target) : target;
  let box = element.getBoundingClientRect();
  if (box.top < 70 || box.bottom > innerHeight - 100) {
    if (element.closest("[data-scroll]") && !element.closest(".bar")) {
      element.scrollIntoView({ block: "center", behavior: "smooth" });
      await wait(650);
      box = element.getBoundingClientRect();
    }
  }
  const spot = at ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  const finger = dot(spot.x, spot.y);
  await wait(420);
  if (at)
    element.dispatchEvent(
      new MouseEvent("click", { bubbles: true, detail: 1, clientX: spot.x, clientY: spot.y }),
    );
  else element.click();
  setTimeout(() => finger.remove(), 260 * quick());
}
/** The key, switch or row of that name on the sheet on show. */
async function named(name: string, within = ".stage > .view"): Promise<HTMLElement> {
  for (let i = 0; i < 150; i++) {
    const found = [
      ...document.querySelectorAll<HTMLElement>(`${within} :is(button, [role="switch"])`),
    ].find(
      (each) =>
        each.checkVisibility() &&
        (each.getAttribute("aria-label") ?? each.textContent).trim().startsWith(name) &&
        !(each as HTMLButtonElement).disabled,
    );
    if (found) return found;
    await new Promise((done) => setTimeout(done, 40));
  }
  throw new Error(`There is no key "${name}".`);
}
const key = async (name: string, sheet?: string) =>
  press(await named(name, sheet && `[data-view="${sheet}"]`));
/** Words come letter by letter, as they are written. */
async function write(selector: string, words: string, from = ""): Promise<void> {
  const into = await there<HTMLInputElement | HTMLTextAreaElement>(selector);
  for (let i = 1; i <= words.length; i++) {
    fill(into, from + words.slice(0, i));
    await wait(words[i - 1] === " " ? 60 : 34);
  }
}
/** A finger that pushes the paper: the app reads a touch, and is told of one. */
async function push(name: string, by: { x?: number; y?: number }): Promise<void> {
  const sheet = await there<HTMLElement>(`[data-view="${name}"]`);
  const from = { x: innerWidth / 2 - (by.x ?? 0) / 2, y: innerHeight * 0.42 };
  const finger = dot(from.x, from.y);
  const touch = (kind: string, part: number) => {
    const at = { clientX: from.x + (by.x ?? 0) * part, clientY: from.y + (by.y ?? 0) * part };
    const event = new Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "touches", { value: kind === "touchend" ? [] : [at] });
    sheet.dispatchEvent(event);
    finger.style.left = `${at.clientX}px`;
    finger.style.top = `${at.clientY}px`;
  };
  await wait(350);
  touch("touchstart", 0);
  for (let i = 1; i <= 22; i++) {
    touch("touchmove", i / 22);
    await wait(16);
  }
  touch("touchend", 1);
  finger.remove();
}
async function scrolls(name: string, far: number): Promise<void> {
  const scroll = await there<HTMLElement>(`[data-view="${name}"] [data-scroll]`);
  scroll.scrollTo({ top: far, behavior: "smooth" });
  await wait(1700);
  scroll.scrollTo({ top: 0, behavior: "smooth" });
  await wait(900);
}
/** Everything has arrived. */
export async function settled(): Promise<void> {
  let calm = 0;
  for (let i = 0; i < 200 * Math.max(1, getPace()) && calm < 3; i++) {
    const moving =
      document.querySelector(".stage > .air > *") !== null ||
      document
        .getAnimations()
        .some(
          (each) =>
            each.playState === "running" &&
            each.effect?.getComputedTiming().iterations !== Infinity,
        );
    calm = moving ? 0 : calm + 1;
    await new Promise((done) => setTimeout(done, 50));
  }
}

/** Has a scene of "Show me" happen, as part of a step. */
function scene(name: string, to: Guide): unknown {
  const found = Object.values(SCENES).find((scenes) => name in scenes)?.[name];
  if (!found) throw new Error(`There is no scene "${name}".`);
  return found(to);
}
const day = (before: number): Place => {
  const at = new Date();
  at.setDate(at.getDate() - before);
  return { view: "paper", ...(before ? { day: todayHere(at) } : {}) };
};
const onLead = async ({ go }: Guide) => {
  await go(day(0));
  const { storyId } = await newest();
  await settled();
  return storyId;
};
/** From the list of the settings to one of their pages, by its row. */
const page =
  (row: string, then?: (to: Guide) => unknown) =>
  async (to: Guide): Promise<void> => {
    await to.go(settings());
    await settled();
    await key(row, "settings");
    await there('[data-view="page"]');
    await settled();
    await to.pause(700);
    await then?.(to);
  };
const opensWith = async (code: string) => {
  await wait(900);
  await digits(code);
};

// ── All of it ────────────────────────────────────────────────────────────────

const CODE = "123456";
const FIRST: Step[] = [
  {
    name: "Setting up, all the way",
    anywhere: true,
    run: async (to) => {
      await scene("Setting up, from the first sheet", to);
      await to.pause(1200);
      await press(".setup-sheet [data-go]");
      await there(".setup-sheet .keys");
      await settled();
      await to.pause(700);
      await digits(CODE, ".setup-sheet");
      await to.pause(1400);
      await digits(CODE, ".setup-sheet");
      const last = await there<HTMLElement>(
        '.setup-sheet:not([hidden]) [aria-label="Note the weather"]',
      );
      await settled();
      await press(last);
      await to.pause(900);
      to.leaves();
      await key("Print the first edition", "three");
    },
  },
  {
    name: "A Feed nobody has written in",
    anywhere: true,
    run: async (to) => {
      await to.pause(900);
      await write(".write-sheet textarea", "The first thing I ever wrote down here.");
      await to.pause(500);
      await press("[data-print]");
      await settled();
      await to.pause(1500);
      await to.go(day(0));
    },
    hold: 2200,
  },
  { name: "Setting up: a key is wrong", scene: "Setting up: a key is wrong", hold: 2200 },
  {
    name: "Setting up: the tables by hand",
    scene: "Setting up: the tables have to be made by hand",
    hold: 2600,
  },
  { name: "Setting up: no live updates", scene: "Setting up: no live updates", hold: 3000 },
  { name: "Signing in: a wrong passcode", scene: "Signing in: a wrong passcode", hold: 1800 },
  { name: "Signing in: too many tries", scene: "Signing in: too many tries", hold: 2600 },
  { name: "Signing in with a phrase", scene: "Signing in with a phrase", hold: 1600 },
  {
    name: "Signing in, on a new device",
    anywhere: true,
    run: async (to) => {
      passcode.now = CODE;
      await scene("Signing in", to);
      await to.pause(900);
      to.leaves();
      await digits(CODE);
    },
    hold: 7000,
  },
];
const WRITING: Step[] = [
  {
    name: "The blank page, and words that fit it",
    run: async ({ go }) => {
      await go({ view: "write" });
      await write(
        ".write-sheet textarea",
        "Snow. It makes the whole street hold its breath, and then somebody’s dog comes out and has the best four minutes of the year.",
      );
    },
  },
  { name: "Printed", run: () => press("[data-print]"), hold: 2600 },
  {
    name: "The paper unfolds",
    run: async ({ go, wide }) => {
      if (wide) return go(day(0));
      await press((await there("[data-paper-icon]")).closest("button") as HTMLElement);
    },
    hold: 2000,
  },
];
const PAPER: Step[] = [
  {
    name: "A story opens",
    run: async (to) => press(`.paper-sheet [data-story="${await onLead(to)}"]`),
    hold: 1800,
  },
  {
    name: "It is corrected",
    run: async (to) => {
      await key("Edit", "story");
      await settled();
      await to.pause(400);
      const field = await there<HTMLTextAreaElement>(".story-sheet textarea");
      await write(".story-sheet textarea", " Then it went in again.", field.value);
      await to.pause(400);
      await key("Print the correction", "story");
    },
    hold: 2200,
  },
  { name: "Its first version", run: () => key("See the first version", "story"), hold: 2200 },
  { name: "And back to its place", run: () => press(".story-sheet .top button") },
  {
    name: "Another story leads",
    run: async (to) => {
      await onLead(to);
      await press(".paper-sheet .item");
      await settled();
      await to.pause(900);
      await key("Make it the lead", "story");
      await to.pause(900);
      await press(".story-sheet .top button");
    },
    hold: 2000,
  },
  {
    name: "Thrown away, and had back",
    run: async (to) => {
      await scene("Thrown away, with a way back", to);
      const undo = await named("Undo", ".slip");
      await to.pause(1800);
      await press(undo);
    },
    hold: 1800,
  },
  {
    name: "The paper beneath",
    run: async (to) => {
      await onLead(to);
      await press(".paper-sheet [data-beneath]");
    },
    hold: 1500,
  },
  {
    name: "Pushed aside by a finger",
    touch: true,
    run: async (to) => {
      await push("paper", { x: 190 });
      await settled();
      await to.pause(900);
      await push("paper", { x: -190 });
    },
  },
  { name: "The seven papers", scene: "The seven papers, one after another" },
  {
    name: "A day with thirty thoughts",
    run: async (to) => {
      await scene("A day with thirty thoughts", to);
      await settled();
      await to.pause(1200);
      await scrolls("paper", 700);
    },
  },
  { name: "A long story", scene: "A long story", hold: 2600 },
  { name: "An old drawing", scene: "A drawing from the Feed before this one", hold: 2400 },
  {
    name: "Pulled down, for a fresh page",
    touch: true,
    run: async (to) => {
      await to.go(day(0));
      await settled();
      await to.pause(500);
      await push("paper", { y: 230 });
    },
  },
];
const PAPERS: Step[] = [
  {
    name: "The paper goes on the pile",
    run: async (to) => {
      await onLead(to);
      await key("Papers", "paper");
    },
    hold: 1800,
  },
  { name: "Years of them", run: () => scrolls("papers", 5200) },
  {
    name: "One opens out of its place",
    run: async (to) => {
      await to.go({ view: "papers" });
      await settled();
      await press((await all(".papers-sheet [data-day]", 5))[4] as HTMLElement);
      await settled();
      await to.pause(1400);
      await key("Papers", "paper");
    },
    hold: 1200,
  },
  {
    name: "A search",
    run: async (to) => {
      await to.go({ view: "papers" });
      await write('.papers-sheet input[type="search"]', "moon train");
    },
    hold: 2200,
  },
  {
    name: "A story from a search, and back",
    run: async (to) => {
      await press(".papers-sheet .hit");
      await settled();
      await to.pause(1400);
      await press(".story-sheet .top button");
      await settled();
      await to.pause(600);
      fill(await there<HTMLInputElement>('.papers-sheet input[type="search"]'), "");
    },
  },
  { name: "A search that finds nothing", scene: "A search that finds nothing", hold: 2000 },
  {
    name: "The paper turns over: the back page",
    run: async (to) => {
      fill(await there<HTMLInputElement>('input[type="search"]', true), "");
      await onLead(to);
      await key("Back page", "paper");
    },
    hold: 3200,
  },
  {
    name: "The year before",
    run: async () => press(await named("20", '[data-view="back"] .back-top')),
    hold: 2600,
  },
  {
    name: "A day out of its square",
    run: async (to) => {
      await to.go({ view: "back" });
      await settled();
      const year = await there<HTMLElement>(".year-grid");
      for (const part of [0.31, 0.36, 0.42, 0.47]) {
        const box = year.getBoundingClientRect();
        await press(year, { x: box.left + box.width * part, y: box.top + box.width * 0.27 });
        await to.pause(300);
        if (location.pathname.includes("/paper")) return;
      }
    },
    hold: 1800,
  },
  {
    name: "And turned to its front again",
    run: async (to) => {
      await to.go({ view: "back" });
      await settled();
      await to.pause(900);
      await key("Front page", "back");
    },
  },
];
const SETTINGS: Step[] = [
  {
    name: "The settings",
    run: async (to) => {
      await to.go({ view: "papers" });
      await settled();
      await key("Settings", "papers");
    },
    hold: 2200,
  },
  {
    name: "The night edition, and day again",
    run: async (to) => {
      await to.go(settings());
      await settled();
      await key("Night edition", "settings");
      await settled();
      await to.pause(1400);
      await key("Night edition", "settings");
    },
  },
  {
    name: "Place, weather and the lock",
    run: async (to) => {
      await to.go(settings());
      await settled();
      for (const name of ["Say where I am", "Note the weather", "Lock"]) {
        await key(name, "settings");
        await to.pause(900);
      }
      // And back, as they were.
      for (const name of ["Say where I am", "Note the weather", "Lock"]) {
        await key(name, "settings");
        await to.pause(300);
      }
    },
  },
  { name: "The passcode", run: page("Passcode"), hold: 1500 },
  {
    name: "A new passcode",
    run: async (to) => {
      await page("Passcode", () => key("Change the passcode", "page"))(to);
      await settled();
      await to.pause(700);
      for (const code of [passcode.now, "246810", "246810"]) {
        await digits(code, '[data-view="page"]');
        await to.pause(1500);
      }
      passcode.now = CODE;
    },
    hold: 1800,
  },
  {
    name: "Devices, and one signed out",
    run: page("Devices", async (to) => {
      await key("Sign out: ", "page");
      await to.pause(500);
    }),
    hold: 1500,
  },
  {
    name: "Write from anywhere",
    run: page("Write from anywhere", () => scrolls("page", 500)),
  },
  { name: "A token is cut out", scene: "A token is cut out", hold: 2400 },
  {
    name: "Everything taken out",
    run: page("Bring in and take out", () => key("Export everything", "page")),
    hold: 3200,
  },
  {
    name: "A file is brought in",
    run: async (to) => {
      await scene("A file to bring in", to);
      await there('[aria-label="What would be brought in"]');
      await to.pause(2200);
      await key("Bring them in", "page");
    },
    hold: 2400,
  },
  {
    name: "Brought back from the bin",
    run: async (to) => {
      const id = await onLead(to);
      await (await journal()).deleteThought(id);
      kick();
      await page("Thrown away", async () => {
        await to.pause(600);
        await key("Bring back", "page");
      })(to);
    },
  },
  {
    name: "A place gets its owner’s name",
    run: page("Places", async (to) => {
      await key("Rename: ", "page");
      await write('[data-view="page"] .one-line input', "Home");
      await to.pause(400);
      await key("Keep", "page");
    }),
    hold: 1800,
  },
];
const LOCK: Step[] = [
  {
    name: "Locked, and opened",
    run: async (to) => {
      await to.go(day(0));
      await settled();
      await scene("Locked", to);
      await opensWith(CODE);
    },
  },
  {
    name: "A wrong passcode, then the right one",
    run: async (to) => {
      await scene("A wrong passcode", to);
      await to.pause(1500);
      await opensWith(CODE);
    },
  },
  {
    name: "Changed on another device",
    run: async (to) => {
      await scene("Changed on another device", to);
      await opensWith(passcode.now);
      await settled();
      passcode.now = CODE;
    },
  },
  {
    name: "What the app switcher shows",
    scene: "What the app switcher shows",
    on: { view: "papers" },
  },
  { name: "Too many tries", scene: "Too many tries", hold: 2600 },
  { name: "Locked with a phrase", scene: "Locked with a phrase", hold: 2000 },
];
const NIGHT: Step[] = [
  {
    name: "Night comes",
    run: async (to) => {
      await onLead(to);
      if (document.querySelector<HTMLElement>(".stage")?.dataset.theme !== "night")
        await scene("Night is switched on there", to);
    },
    hold: 2000,
  },
  { name: "The seven papers, by night", scene: "The seven papers, one after another" },
  { name: "The papers, by night", run: ({ go }) => go({ view: "papers" }), hold: 1600 },
  { name: "The back page, by night", run: ({ go }) => go({ view: "back" }), hold: 2600 },
  { name: "The settings, by night", run: ({ go }) => go(settings()), hold: 1600 },
  { name: "The blank page, by night", run: ({ go }) => go({ view: "write" }), hold: 1600 },
  { name: "That is all of it", run: ({ go }) => go(day(0)), hold: 2600 },
];

async function all(selector: string, many: number): Promise<HTMLElement[]> {
  for (let i = 0; i < 150; i++) {
    const found = [...document.querySelectorAll<HTMLElement>(selector)];
    if (found.length >= many) return found;
    await new Promise((done) => setTimeout(done, 40));
  }
  throw new Error(`There are not ${many} of ${selector}.`);
}

/** Scenes that a step above goes through on its way. */
const GONE_THROUGH = [
  "Setting up, from the first sheet",
  "Signing in",
  "The first time on a device",
  // (At the end, where night comes.)
  "Night is switched on there",
  "A Feed nobody has written in",
  "The ten years again",
  "Locked",
  "A wrong passcode",
  "A thought is written and printed",
  "A new passcode, on the squares",
  "A file to bring in",
  "Thrown away, with a way back",
];
const HOLDS: Record<string, number> = {
  "The wire, on a busy minute": 1200,
  "Your Supabase does not answer": 1500,
  "The connection is tested": 5200,
  "Tested: a key is refused": 5200,
  "Tested: no live updates": 5200,
  "The tables are brought up to date": 3200,
  "The tables, by hand": 3200,
  "Two written with no signal, then sent": 3200,
  "The same story edited on both": 2600,
};
/** Every other scene there is: one that is added to "Show me" is in the tour by itself. */
function theRest(): Step[] {
  const SLIPS = SCENES.Slips ?? {};
  const before = [...FIRST, ...WRITING, ...PAPER, ...PAPERS, ...SETTINGS, ...LOCK];
  const taken = new Set([...GONE_THROUGH, ...before.flatMap((step) => [step.scene ?? step.name])]);
  return Object.values(SCENES)
    .flatMap((scenes) => Object.keys(scenes))
    .filter((name) => !taken.has(name))
    .map((name) => ({
      name,
      scene: name,
      hold: HOLDS[name] ?? 2200,
      ...(name in SLIPS ? { on: day(0) } : {}),
    }));
}

export const TOUR: Step[] = [
  ...FIRST,
  ...WRITING,
  ...PAPER,
  ...PAPERS,
  ...SETTINGS,
  ...theRest(),
  ...LOCK,
  ...NIGHT,
];
