// What "Show me" can show (spec 18): the pages, movements and messages of Feed that nobody comes by
// just by looking around. Each is the real thing: something is made to happen to the app, on its
// invented server or its invented network, and the app does what it does.
import type { SlipOf } from "@/components/edition/slip";
import { journal, kick } from "@/lib/client/journal";
import { updateLock } from "@/lib/client/lock";
import { makeVerifier } from "@/lib/client/verifier";
import { passcode, server } from "@/lib/demo/server";
import { freshLock, nextJournal, signal, whereabouts, world } from "@/lib/demo/world";
import { addressOf, type Place, type SettingsPage } from "@/lib/edition/address";
import { todayHere } from "@/lib/edition/today";
import type { Happening, Journal } from "@/workers/demo.worker";

/** What of the app can be asked for from outside it. */
export interface AppHands {
  go: (place: Place) => Promise<void>;
  give: (slip: SlipOf) => void;
  lock: () => void;
}
/** The two pages that are before the app. In the demo they lie over it. */
export type Over = "setup" | "sign in";
export interface Hands extends AppHands {
  over: (page: Over) => Promise<void>;
  /** Waits; and ends the scene there, if another has been chosen meanwhile. */
  pause: (ms: number) => Promise<void>;
}
export type Scene = (to: Hands) => unknown;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const root = document.documentElement;
/** Waits for something to be on the page. */
export async function there<T extends Element>(selector: string, hidden = false): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const found = [...document.querySelectorAll<T>(selector)].find(
      (each) => hidden || each.checkVisibility(),
    );
    if (found) return found;
    await wait(40);
  }
  throw new Error(`Nothing on the page is ${selector}.`);
}
const tap = async (selector: string) => (await there<HTMLElement>(selector)).click();
/** Puts words into a field as typing them would. */
export function fill(into: HTMLInputElement | HTMLTextAreaElement, words: string): void {
  // (Past React, which would otherwise think that it had put them there itself.)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(into), "value")?.set?.call(into, words);
  into.dispatchEvent(new Event("input", { bubbles: true }));
}
async function print(words: string): Promise<void> {
  fill(await there<HTMLTextAreaElement>(".write-sheet textarea"), words);
  await wait(700);
  await tap("[data-print]");
}
export async function digits(typed: string, on = ".lock-sheet"): Promise<void> {
  await there(`${on} .keys:not([data-resting])`);
  for (const key of typed) {
    dispatchEvent(new KeyboardEvent("keydown", { key }));
    await wait(110);
  }
}

const dayBefore = (days: number) => {
  const at = new Date();
  at.setDate(at.getDate() - days);
  return at;
};
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const at = (day: Date, hour: number, minute = 0) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime();
const happens = (what: Happening) => world({ kind: "happens", what });

/** Scenes that are the app opened anew, and nothing more. */
export const OPENS = new Set<Scene>();
const anew = (journal: Journal, place?: Place): Scene => {
  const scene = () => reopen(journal, place);
  OPENS.add(scene);
  return scene;
};
const THEN = "fd-demo-then";
let leaving = false;
/** This page is on its way out: it has no more to show. */
export const isLeaving = () => leaving;
/** Opens the app anew with a journal, at an address, and goes on with a scene there. */
export function reopen(journal: Journal, place: Place = { view: "write" }, then?: string): void {
  freshLock();
  nextJournal(journal);
  // (Until this page is gone, whatever is chosen last is what the next one is opened for.)
  leaving = true;
  if (then) sessionStorage.setItem(THEN, then);
  else sessionStorage.removeItem(THEN);
  location.assign(addressOf(place));
}
/** The scene that this page was opened for. */
export function andThen(): string | undefined {
  const then = sessionStorage.getItem(THEN) ?? undefined;
  sessionStorage.removeItem(THEN);
  return then;
}

const setup =
  (trouble?: typeof server.trouble): Scene =>
  async ({ over, pause }) => {
    Object.assign(server, { stage: "connect", trouble });
    // It ends in a Feed that nobody has written in.
    nextJournal("empty");
    await over("setup");
    for (const [name, value] of Object.entries({
      supabase_url: "https://supabase.example",
      anon_key: "an invented key",
      service_role_key: "another invented key",
    }))
      (await there<HTMLInputElement>(`input[name="${name}"]`)).value = value;
    // What goes wrong is shown going wrong. The first time through, every key is the visitor's.
    if (!trouble) return;
    await pause(1100);
    const go = await there<HTMLElement>(".setup-sheet [data-go]", true);
    go.scrollIntoView({ block: "center", behavior: "smooth" });
    await pause(500);
    go.click();
  };
const signIn =
  (before?: () => void, after?: () => unknown): Scene =>
  async ({ over }) => {
    before?.();
    // It ends on a device that has none of the papers yet.
    nextJournal("arriving");
    await over("sign in");
    await after?.();
  };
const locked =
  (change: Parameters<typeof updateLock>[0] = {}, after?: () => unknown): Scene =>
  async ({ lock }) => {
    updateLock({ after: 0, ...change });
    lock();
    await after?.();
  };
export const settings = (page?: SettingsPage): Place => ({
  view: "settings",
  ...(page ? { page } : {}),
});
/** Whether a story is one that was written, and not the shape of one that is being read. */
const isThere = (story: HTMLElement | null) => /^[0-9a-f-]{36}$/.test(story?.dataset.story ?? "");
const onPaper =
  (then: () => unknown): Scene =>
  async ({ go }) => {
    await go({ view: "paper" });
    // Its own words are on it, and not only their shape: what comes from now on is news.
    while (!isThere(document.querySelector<HTMLElement>(".paper-sheet [data-story]")))
      await wait(60);
    await wait(900);
    await then();
  };

/** The page of the connection, opened: also when it is what is shown already. */
const atConnection = async ({ go }: Hands) => {
  if (location.pathname.endsWith("/settings/connection")) await go(settings());
  await go(settings("connection"));
};
/** The keys at the end of the page of the connection. */
const testKeys = async (to: Hands): Promise<HTMLElement[]> => {
  await atConnection(to);
  await to.pause(1400);
  const keys = await there<HTMLElement>(".page-sheet .checks + .two-lines + .two-keys", true);
  keys.scrollIntoView({ block: "center", behavior: "smooth" });
  await to.pause(700);
  return [...keys.querySelectorAll("button")];
};
const tested =
  (wrong?: typeof server.wrong): Scene =>
  async (to) => {
    server.wrong = wrong;
    (await testKeys(to))[0]?.click();
  };
const atTables = async (to: Hands) => {
  (await testKeys(to))[1]?.click();
};

const PHRASE = "two boats";
const TOO_MANY = 30_000;
/** Scenes that begin on a page opened anew, so that nothing of it has been read before. */
export const ANEW = new Set([
  "Devices and tokens, from a slow server",
  "Devices, with the server away",
]);
/** Scenes that are about the lock itself, or that lie over everything. */
export const ALONE = new Set(["Starting", "The lock"]);

export const SCENES: Record<string, Record<string, Scene>> = {
  Starting: {
    "Setting up, from the first sheet": setup(),
    "Setting up: a key is wrong": setup("key"),
    "Setting up: the tables have to be made by hand": setup("tables"),
    "Setting up: no live updates": setup("quiet"),
    "Signing in": signIn(),
    "Signing in: a wrong passcode": signIn(undefined, () => digits("000000")),
    "Signing in: too many tries": signIn(
      () => Object.assign(server, { fails: 5, until: Date.now() + TOO_MANY }),
      () => digits("000000"),
    ),
    "Signing in with a phrase": signIn(() => {
      passcode.now = PHRASE;
    }),
    "The first time on a device": anew("arriving"),
    "A Feed nobody has written in": anew("empty"),
    "The ten years again": anew("years"),
  },
  "The lock": {
    Locked: locked(),
    "A wrong passcode": locked({}, () => digits("000000")),
    "Too many tries": async (to) => locked({ fails: 5, until: Date.now() + TOO_MANY })(to),
    "Changed on another device": async (to) => {
      passcode.now = "271828";
      await locked({ stale: true })(to);
    },
    "Locked with a phrase": async (to) => {
      passcode.now = PHRASE;
      const verifier = await makeVerifier(PHRASE);
      await locked({ verifier, shape: { kind: "phrase", length: null } })(to);
    },
    "What the app switcher shows": async () => {
      root.dataset.cover = "";
      await wait(2500);
      delete root.dataset.cover;
    },
  },
  "Signal and server": {
    "The signal goes, and comes back": async ({ pause }) => {
      signal(false);
      await pause(4000);
      signal(true);
    },
    "Two written with no signal, then sent": async ({ go, pause }) => {
      await go({ view: "write" });
      signal(false);
      await pause(900);
      await print("The train has stopped in a field, and the field does not mind.");
      await pause(1500);
      await print("Still the field.");
      await pause(2600);
      signal(true);
    },
    "The server will not take a thought": async ({ go }) => {
      await go({ view: "write" });
      await happens("refuses");
      await print("This one is too good for a database.");
    },
    "Signed out from somewhere else": async ({ go }) => {
      await go({ view: "write" });
      await happens("signs out");
      await print("Nobody told me I had left.");
    },
    "Devices and tokens, from a slow server": async ({ go, pause }) => {
      server.slow = 2400;
      await go(settings("devices"));
      await pause(4600);
      await go(settings("write-from-anywhere"));
    },
    "Devices, with the server away": async ({ go }) => {
      server.away = true;
      await go(settings("devices"));
    },
  },
  "Another device": {
    "One more is printed there": onPaper(() => happens("one more")),
    "One is thrown away there": onPaper(async () => {
      const { storyId } = await newest();
      await world({
        kind: "elsewhere",
        ops: [{ op_id: crypto.randomUUID(), kind: "thought.delete", id: storyId }],
      });
    }),
    "The same story edited on both": onPaper(async () => {
      const { storyId, row } = await newest();
      const { body, revision } = row;
      await world({
        kind: "elsewhere",
        quietly: true,
        ops: [
          {
            op_id: crypto.randomUUID(),
            kind: "thought.edit",
            id: storyId,
            base_revision: revision,
            changes: { body: `${body} That is what the other phone says.` },
          },
        ],
      });
      await (await journal()).editThought(storyId, { body: `${body} That is what this one says.` });
      kick();
      await wait(900);
      await tap(`.paper-sheet [data-story="${storyId}"]`);
    }),
    "Night is switched on there": async () => {
      const night = document.querySelector<HTMLElement>(".stage")?.dataset.theme === "night";
      await world({
        kind: "elsewhere",
        ops: [
          {
            op_id: crypto.randomUUID(),
            kind: "settings.set",
            changes: { theme: night ? "day" : "night" },
          },
        ],
      });
    },
  },
  "The connection": {
    "The wire, on a busy minute": async (to) => {
      await atConnection(to);
      for (let i = 0; i < 14; i++) {
        await to.pause(300 + 900 * Math.random());
        void happens("one more");
      }
    },
    "The wire goes dead, and comes back": async (to) => {
      await atConnection(to);
      await to.pause(2500);
      signal(false);
      await to.pause(4500);
      signal(true);
    },
    "Your Supabase does not answer": async (to) => {
      await atConnection(to);
      await to.pause(1500);
      for (let i = 0; i < 4; i++) {
        await happens("stumbles");
        await to.pause(1300);
      }
      await to.pause(2500);
      await happens("recovers");
    },
    "The connection is tested": tested(),
    "Tested: a key is refused": tested("service"),
    "Tested: no live updates": tested("live"),
    "The tables are brought up to date": async (to) => {
      server.behind = 2;
      await atTables(to);
    },
    "The tables, by hand": async (to) => {
      Object.assign(server, { behind: 1, byItself: false, trouble: "tables" });
      await atTables(to);
    },
    "A reset that was left on": async (to) => {
      server.reset = true;
      await atConnection(to);
      (await there(".alarm")).scrollIntoView({ block: "center" });
    },
  },
  Slips: {
    "A new edition is ready": ({ give }) =>
      give({
        about: "new edition",
        text: "A new edition is ready",
        action: { name: "Open it", run: () => location.reload() },
      }),
    "To keep Feed on the Home Screen": ({ give }) =>
      give({
        about: "home screen",
        text: "To keep Feed as an app: Share, then Add to Home Screen.",
      }),
    "Thrown away, with a way back": onPaper(async () => {
      const { storyId } = await newest();
      await tap(`.paper-sheet [data-story="${storyId}"]`);
      await wait(1300);
      await tap('.story-sheet [aria-label="Throw away"]');
    }),
  },
  "Pages with nothing on them": {
    "Today, before anything is printed": anew("empty", { view: "paper" }),
    "No papers so far": anew("empty", { view: "papers" }),
    "Too early for a crossword": anew("few", { view: "back" }),
    "A search that finds nothing": async ({ go }) => {
      await go({ view: "papers" });
      fill(await there<HTMLInputElement>('.papers-sheet input[type="search"]'), "giraffe tram");
    },
    "Nothing thrown away": ({ go }) => go(settings("thrown-away")),
  },
  "Papers and stories": {
    "A thought is written and printed": async ({ go }) => {
      await go({ view: "write" });
      await wait(400);
      await print("Every song sounds better when you’re the one who found it.");
    },
    "The seven papers, one after another": async ({ go, pause }) => {
      for (let i = 1; i <= 7; i++) {
        await go({ view: "paper", day: todayHere(dayBefore(i)) });
        await pause(1100);
      }
    },
    "A day with thirty thoughts": async ({ go }) => {
      const day = dayBefore(9);
      await world({
        kind: "elsewhere",
        ops: Array.from({ length: 30 }, (_, i) => ({
          op_id: crypto.randomUUID(),
          kind: "thought.create" as const,
          thought: {
            id: crypto.randomUUID(),
            body: SMALL_NEWS[i % SMALL_NEWS.length] as string,
            written_at: new Date(at(day, 7 + Math.floor(i / 2), (i % 2) * 30)).toISOString(),
            tz: zone(),
          },
        })),
      });
      await go({ view: "paper", day: todayHere(day) });
    },
    "A long story": async ({ go }) => {
      const { id } = await (
        await journal()
      ).createThought({ body: LONG, tz: zone(), writtenAt: at(dayBefore(2), 21, 40) });
      kick();
      await go({ view: "story", id });
    },
    "A drawing from the Feed before this one": async ({ go }) => {
      const day = dayBefore(4);
      await world({
        kind: "drawing",
        body: "The hill, badly.",
        written_at: new Date(at(day, 23, 50)).toISOString(),
        tz: zone(),
      });
      await go({ view: "paper", day: todayHere(day) });
    },
  },
  "In the settings": {
    "A new passcode, on the squares": ({ go }) => go(settings("new-passcode")),
    "A token is cut out": async ({ go }) => {
      await go(settings("write-from-anywhere"));
      await wait(900);
      await tap(".cutting button");
    },
    "The device will not say where it is": async ({ go }) => {
      whereabouts.refuse = true;
      sessionStorage.removeItem("fd-place-here");
      await go(settings());
      await wait(700);
      await tap('.settings-sheet [aria-label="Say where I am"]');
    },
    "A file to bring in": async ({ go }) => {
      await go(settings("bring-in-and-take-out"));
      const field = await there<HTMLInputElement>('.page-sheet input[type="file"]', true);
      const files = new DataTransfer();
      files.items.add(new File([ROWS], "notes.csv", { type: "text/csv" }));
      field.files = files.files;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    },
  },
};

/** The story that leads the paper on show. */
export async function newest() {
  // (On a page that has only just been opened, the journal may be behind the paper.)
  for (let i = 0; i < 100; i++) {
    const lead = await there<HTMLElement>(".paper-sheet [data-story]");
    const storyId = lead.dataset.story as string;
    const row = await (await journal()).get(storyId);
    if (row) return { storyId, row };
    await wait(40);
  }
  throw new Error("The paper has no story.");
}

/**
 * Everything is as it was before the last scene: the server, the network, the lock. `still` throws
 * when yet another scene has been chosen.
 */
export async function clear(still: () => void): Promise<void> {
  Object.assign(server, {
    behind: 0,
    byItself: true,
    reset: false,
    wrong: undefined,
    slow: 140,
    away: !navigator.onLine,
    stage: "complete",
    trouble: undefined,
  });
  whereabouts.refuse = false;
  if (!navigator.onLine) signal(true);
  void happens("takes back");
  void happens("recovers");
  freshLock();
  const store = await journal();
  for (const letter of await store.deadLetters()) await store.dropDeadLetter(letter.n);
  // Every slip that is waiting is answered, one after another.
  for (let i = 0; i < 6; i++) {
    const slip = document.querySelector(".slips .slip");
    if (!slip) break;
    // (News is let in, or it would be the news of the next scene too.)
    const answers = [...slip.querySelectorAll("button")];
    (answers.find((each) => each.textContent === "Show") ?? answers.at(-1))?.click();
    await wait(700);
    still();
  }
}

/** The app has read its journal and shows what it was opened at. */
export async function begun(): Promise<void> {
  await there(".stage[data-sync]");
  // (The quiet line is the last thing it says.)
  while (!document.querySelector(".quiet-line")?.textContent) await wait(60);
}

/** Whether the page has to be opened anew first, for a scene that needs the app in front of it. */
export const covered = () => root.dataset.lock !== undefined;
export const openFor = (scene: string) => reopen("years", { view: "write" }, scene);

const LONG =
  "The bakery has moved the good bread to the back, and everyone pretends not to have noticed. " +
  "You go in for one thing and come out having walked past all the others, which I suppose is the idea. ".repeat(
    3,
  ) +
  "Today a man stood in front of the empty shelf by the door for a full minute, the way people stand in front of a house they used to live in.\n\n" +
  "I bought two loaves. One was still warm, and I have not told anybody.";
const SMALL_NEWS = [
  "Snow. It makes the whole street hold its breath.",
  "The lift said goodbye to me.",
  "Someone has drawn a very good horse on the bus stop.",
  "Do pigeons know they live in a city?",
  "Soup again. No complaints.",
  "The new neighbour has a cello and, thank goodness, can play it.",
  "Lost a glove, found a better one.",
  "The moon was out at noon like it had forgotten to go home.",
];
const ROWS = `date,text,place
2020-05-01T08:10:00Z,"Coffee, then rain.",Porto
2020-05-02T12:00:00Z,A row with a place.,Porto
not a day,This one cannot be read.,
`;
