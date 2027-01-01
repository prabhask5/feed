// The journeys (spec 18): all of Feed, as somebody comes by it. Each is one walk through the app from
// where it is opened, and gets everywhere by pressing what is on the page; nothing jumps. What goes
// wrong in life goes wrong on the way. Everything Feed can show is in one of them, once by day, and
// the walk by night has all of the look again.
//
// A new screen, movement or message gets its moment here, where it would happen.
import type { Op } from "@feed/local";
import type { MESSAGES, SlipOf } from "@/lib/edition/messages";
import { journal } from "@/lib/client/journal";
import type { Theme } from "@/lib/client/theme";
import { VERSION } from "@/lib/version";
import { opens } from "./opens";
import { updateLock } from "@/lib/client/lock";
import { makeVerifier } from "@/lib/client/verifier";
import { forward } from "@/lib/demo/clock";
import { passcode, server } from "@/lib/demo/server";
import { signal, whereabouts, world, nextSlow, spoil } from "@/lib/demo/world";
import type { Place } from "@/lib/edition/address";
import { todayHere } from "@/lib/edition/today";
import type { Happening, Journal, Written } from "@/workers/demo.worker";
import {
  all,
  boardDown,
  choose,
  code,
  comes,
  gone,
  isWide,
  key,
  named,
  press,
  push,
  reach,
  rest,
  says,
  scrollTo,
  settled,
  there,
  write,
} from "./hand";

/** What of the app can be asked for from outside it: what the phone does, and not the owner. */
export interface AppHands {
  give: (make: (words: typeof MESSAGES) => SlipOf) => void;
  lock: () => void;
}
/** The two pages that are before the app. In the demo they lie over it. */
export type Over = "setup" | "sign in";
export interface Hands extends AppHands {
  over: (page: Over | undefined) => Promise<void>;
  /**
   * What is pressed next leaves the page: the journey goes on, on the one after it. `written`: what
   * has been written on the way, which a page does not remember of the one before.
   */
  leaves: (next?: { journal?: Journal; written?: Written[] }) => void;
  /** It is on its way to further on than the next moment. */
  isPassing: () => boolean;
}
export interface Moment {
  /** The part of the journey that begins with it. */
  part?: string;
  /** Said at the head of the page while it happens. */
  says: string;
  does?: (to: Hands) => unknown;
  /** What a jump to further on does in its place, where that comes to the same (see player.ts). */
  passed?: (to: Hands) => unknown;
  /** How long it is looked at when nothing moves any more. */
  hold?: number;
  /** Only a phone has it. */
  touch?: boolean;
}
export interface Journey {
  name: string;
  about: string;
  /** What it is opened with, and where. */
  journal: Journal;
  at?: Place;
  night?: boolean;
  /** What is in it beside the invented thoughts. */
  written?: () => Written[];
  /** Before it is seen. */
  ready?: (to: Hands) => unknown;
  moments: Moment[];
}

// ── What happens around the owner ────────────────────────────────────────────

const day = (before: number, hour: number, minute = 0): number => {
  const at = new Date();
  return new Date(at.getFullYear(), at.getMonth(), at.getDate() - before, hour, minute).getTime();
};
const happens = (what: Happening) => world({ kind: "happens", what });
type Doing = Op extends infer One ? (One extends Op ? Omit<One, "op_id"> : never) : never;
const elsewhere = (doing: Doing[], quietly = false) =>
  world({
    kind: "elsewhere",
    quietly,
    ops: doing.map((op) => ({ ...op, op_id: crypto.randomUUID() }) as Op),
  });
/** The viewer's own theme, while a journey shows the other one. */
let worn: Theme = "system";
/** Minutes ago, but still today. */
const lately = (minutes: number) => Math.max(day(0, 0) + 1000, Date.now() - minutes * 60_000);
/** The story that leads the paper on show. */
const leading = async () => {
  for (let i = 0; i < 1000; i++) {
    const id = (await there(".paper-sheet .lead")).dataset.story as string;
    const row = await (await journal()).get(id);
    if (row) return row;
    await new Promise((done) => setTimeout(done, 40));
  }
  throw new Error("The paper has no story.");
};
const today = (): Written[] => [
  {
    body: "Coffee on the back step. The cat from number nine has opinions about it.",
    at: lately(190),
  },
  { body: "Idea: a lamp that dims when the sun outside does.", at: lately(121) },
  {
    body: "The bakery smells like six in the morning, even at four in the afternoon.",
    at: lately(64),
  },
];

const SETUP = ".setup-sheet:not([hidden])";
const PAGE = '[data-view="page"]';
const STORY = ".story-sheet";
const PAPER = ".paper-sheet";
/** The first story under the lead. On a very full day each of them is only a line. */
const UNDER = `${PAPER} .column :is(.item, .brief)`;
const PAPERS = ".papers-sheet";
const LOST = ".lost-sheet";
const BACK = '[data-view="back"]';
const SETTINGS = ".settings-sheet";
/** The window that asks first. */
const ASKS = ".asking";
const CODE = "123456";
const NEW_CODE = "24682468";
const OLD_WORDS = "the blue bicycle";
/** The Feed after this one. */
const NEXT_VERSION = VERSION.replace(/\d+$/, (last) => String(Number(last) + 1));
const scroller = (sheet: string) => there(`${sheet} [data-scroll]`);
const down = async (sheet: string, far: number, ms?: number) => {
  const scroll = await scroller(sheet);
  await scrollTo(scroll, scroll.scrollTop + far, ms);
};
const head = async (sheet: string) => scrollTo(await scroller(sheet), 0, 700);
const row = (name: string) => key(name, SETTINGS);
const back = () => press(`${PAGE} .top button`);
/** On a phone the paper is a sheet of its own; on a wide page it lies beside the blank one. */
const toPaper = async () => {
  if (isWide()) {
    if (all(`${PAPER} .name`).length > 0) return;
    if (all(`${BACK} .bar`).length > 0) return key("Front page", BACK);
    if (all(`${PAPERS} .bar`).length > 0) return key("Today", PAPERS);
    return press(`${STORY} .top button`);
  }
  if (all(`${PAPER} .ears`).length > 0) return;
  await press((await there("[data-paper-icon]")).closest("button") as HTMLElement);
  await there(`${PAPER} .top, ${PAPER} .ears`);
};
const toWrite = async () => {
  if (isWide()) return press(".write-sheet textarea");
  if (all("[data-print]").length > 0) return;
  await press(await named("Write", '[data-view]:not([data-view="write"])'));
  await there("[data-print]");
};
/** The paper of the day before: a phone's comes with a swipe. */
const before = () => (isWide() ? press(`${PAPER} [data-beneath]`) : push({ x: 200 }));
/** The story that is told further in "An ordinary day". */
const onTheBus = () =>
  all(`${PAPER} [data-story]`).find((each) => each.textContent.includes("at the bus stop")) ??
  UNDER;
/** It leaves nothing behind: whoever is on the way to somewhere else passes it over. */
const nothing = () => undefined;
/** The phone has room for one write less than is asked of it. */
const isFull = () => {
  const { prototype } = IDBObjectStore;
  const { add } = prototype;
  prototype.add = function (this: IDBObjectStore, ...what: Parameters<typeof add>) {
    if (this.name !== "thoughts") return add.apply(this, what);
    prototype.add = add;
    this.transaction.abort();
    throw new DOMException("There is no room.", "QuotaExceededError");
  };
};
const print = async (words: string) => {
  await write(".blank textarea", words);
  await press("[data-print]");
};

// ── A new Feed ───────────────────────────────────────────────────────────────

const NEW: Journey = {
  name: "A new Feed",
  about: "Setting it up, and the first thing you ever write in it.",
  journal: "empty",
  ready: async ({ over }) => {
    Object.assign(server, { stage: "connect", troubles: ["starting", "key", "tables", "quiet"] });
    await over("setup");
  },
  moments: [
    {
      part: "Where it lives",
      says: "Feed keeps everything in your own Supabase. It asks where that is.",
      does: async () => {
        await write(`${SETUP} [name="supabase_url"]`, "supabase", { ms: 60 });
        boardDown();
        (document.activeElement as HTMLElement | null)?.blur();
        await says("That is not an address");
        await settled();
      },
      hold: 2600,
    },
    {
      says: "That was no address. This is one, and what is there is still starting.",
      does: async () => {
        await write(`${SETUP} [name="supabase_url"]`, "https://supabase.example", {
          ms: 34,
          instead: true,
        });
        boardDown();
        (document.activeElement as HTMLElement | null)?.blur();
        await says("it is not well just now");
        await settled();
      },
      hold: 2600,
    },
    {
      says: "A minute later it answers. Then the first of its keys.",
      does: async () => {
        await write(`${SETUP} [name="supabase_url"]`, "https://supabase.example", {
          ms: 34,
          instead: true,
        });
        await write(`${SETUP} [name="anon_key"]`, "eyJhbGciOi.anon", { ms: 40 });
      },
      hold: 700,
    },
    {
      says: "Each is looked at as you leave it. This one is the same key again.",
      does: async () => {
        await write(`${SETUP} [name="service_role_key"]`, "eyJhbGciOi.anon", { ms: 40 });
        boardDown();
        (document.activeElement as HTMLElement | null)?.blur();
        await says("That is the publishable key again");
      },
      hold: 2800,
    },
    {
      says: "For a Supabase that needs it, there is one more field.",
      passed: nothing,
      does: async () => {
        const more = await there(`${SETUP} summary`);
        await press(more);
        await rest(1700);
        await press(more);
      },
      hold: 700,
    },
    {
      part: "A wrong key",
      says: "Then it tries all of it. One of the keys is refused, and it says which.",
      does: async () => {
        await write(`${SETUP} [name="service_role_key"]`, "eyJhbGciOi.wrong", {
          ms: 40,
          instead: true,
        });
        boardDown();
        await key("Connect", SETUP);
        await says("The secret key was refused");
      },
      hold: 3000,
    },
    {
      part: "Tables by hand",
      says: "You put it right. Now this Supabase wants its tables made by hand.",
      does: async () => {
        await write(`${SETUP} [name="service_role_key"]`, "eyJhbGciOi.right", {
          ms: 40,
          instead: true,
        });
        boardDown();
        await rest(400);
        await key("Connect", SETUP);
        await named("Check again", SETUP);
        await settled();
        await reach(await named("Check again", SETUP));
      },
      hold: 3600,
    },
    {
      says: "You close it to run the SQL. Back again, it knows how far you were.",
      does: ({ over }) => over("setup"),
      hold: 3200,
    },
    {
      says: "It finds the tables, and goes on. It works without live updates, too.",
      does: async () => {
        await key("Connect", SETUP);
        await there(`${SETUP} .keys`);
      },
      hold: 1500,
    },
    {
      part: "A passcode",
      says: "You choose a passcode, and type it twice. The second time you slip.",
      does: async () => {
        await code(CODE, SETUP);
        await says("Once more");
        await settled();
        await rest(800);
        await code("123465", SETUP);
        await says("From the start");
        await settled();
      },
      hold: 1500,
    },
    {
      says: "Again, and right this time.",
      does: async () => {
        await code(CODE, SETUP);
        await says("Once more");
        await settled();
        await rest(500);
        await code(CODE, SETUP);
        await named("Not now", SETUP);
      },
      hold: 2600,
    },
    {
      part: "Two small things",
      says: "A passkey can wait. You look back, and nothing is lost.",
      passed: () => key("Not now", SETUP),
      does: async () => {
        await key("Not now", SETUP);
        await there(`${SETUP} [aria-label="Note the weather"]`);
        await settled();
        await rest(1400);
        await key("Back", SETUP);
        await there(`${SETUP} .slots`);
        await settled();
        await rest(900);
        await key("Back", SETUP);
        await there(`${SETUP} .checks`);
        await settled();
        await rest(1600);
        await key("Connect", SETUP);
        await there(`${SETUP} .keys`);
        await settled();
        for (const _ of ["once", "twice"]) {
          await code(CODE, SETUP);
          await settled();
          await rest(400);
        }
        await there(`${SETUP} [aria-label="Note the weather"]`);
      },
      hold: 1200,
    },
    {
      says: "Two small things, if you like them. Then the first edition.",
      does: async ({ leaves }) => {
        await press(await named("Say where I am", SETUP));
        await rest(1500);
        await press(await named("Note the weather", SETUP));
        await rest(900);
        leaves();
        await key("Print the first edition", SETUP);
      },
      hold: 2400,
    },
    {
      part: "Nothing yet",
      says: "Nothing is in the paper yet.",
      does: toPaper,
      hold: 3600,
    },
    {
      says: "No papers so far, either.",
      does: () => key("Papers", PAPER),
      hold: 3600,
    },
    {
      says: "And it is too early for the back page.",
      does: () => key("Back page", PAPERS),
      hold: 4200,
    },
    { part: "The first thought", says: "So you write.", does: toWrite, hold: 1200 },
    {
      says: "An empty page is not printed.",
      does: () => press("[data-print]"),
      hold: 1500,
    },
    {
      says: "The first thing you ever wrote down here.",
      does: () => print("The kettle sounds like it has something to say."),
      hold: 2600,
    },
    { says: "It is the front page.", does: toPaper, hold: 3600 },
    {
      says: "In Safari, Feed says once how to keep it on the Home Screen.",
      does: async ({ give }) => {
        give(({ home }) => home());
        await rest(3000);
        await press('.slip [aria-label="Put this away"]');
      },
    },
  ],
};

// ── An ordinary day ──────────────────────────────────────────────────────────

const ORDINARY: Journey = {
  name: "An ordinary day",
  about: "Writing, reading today’s paper, and changing your mind.",
  journal: "years",
  written: today,
  moments: [
    {
      part: "Feed opens",
      says: "You press its icon. An F is struck, and you are on the page inside it.",
      does: opens,
      hold: 1400,
    },
    {
      part: "A new edition",
      says: "A new edition of Feed came while you were away. You take it.",
      does: async ({ give, leaves }) => {
        await rest(900);
        give(({ edition }) => edition(() => location.reload()));
        await there(".slip");
        await rest(2200);
        leaves();
        await press(".slip button");
      },
      hold: 1200,
    },
    {
      part: "Printing",
      says: "Something crosses your mind. A few words are set large.",
      does: () => write(".blank textarea", "It snowed. Nobody told the magnolia."),
      hold: 1500,
    },
    {
      says: "Printed. It flies into today’s paper.",
      does: () => press("[data-print]"),
      hold: 2600,
    },
    {
      says: "More words are set smaller, so that they always fit.",
      does: () =>
        write(
          ".blank textarea",
          "The man at the bus stop was reading the end of a very long book, one hand on the last page as if it might leave without him.",
          { ms: 46 },
        ),
      hold: 1300,
    },
    { says: "Printed.", does: () => press("[data-print]"), hold: 2300 },
    {
      says: "A word that never ends goes on in the next line.",
      does: () =>
        print("Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch has a railway station."),
      hold: 2300,
    },
    { part: "Today’s paper", says: "Today’s paper unfolds.", does: toPaper, hold: 3600 },
    {
      says: "The newest leads. The others are in the columns below.",
      passed: nothing,
      does: async () => {
        await down(PAPER, 520, 1800);
        await rest(1500);
        await head(PAPER);
      },
      hold: 900,
    },
    { part: "The lead", says: "A story opens.", does: () => press(onTheBus()), hold: 3000 },
    {
      says: "You would rather have this one on top.",
      does: () => key("Make it the lead", STORY),
      hold: 1800,
    },
    { says: "Back in the paper, it leads.", does: () => press(`${STORY} .top button`), hold: 3000 },
    {
      part: "A correction",
      says: "You start to change a word, and leave it as it was.",
      does: async () => {
        await press(`${PAPER} .lead`);
        await settled();
        await rest(900);
        await key("Edit", STORY);
        await settled();
        await write(`${STORY} textarea`, " Or", { ms: 90 });
        await rest(500);
        await key("Leave it as it was", STORY);
      },
      hold: 1500,
    },
    {
      says: "Then you do correct it.",
      does: async () => {
        await key("Edit", STORY);
        await settled();
        await write(`${STORY} textarea`, " It got off at the next stop.");
        await key("Print the correction", STORY);
      },
      hold: 2800,
    },
    {
      says: "What it said before is kept.",
      passed: nothing,
      does: async () => {
        await key("See the first version", STORY);
        await rest(3200);
        await key("Hide the first version", STORY);
      },
      hold: 1200,
    },
    {
      part: "Thrown away",
      says: "You throw it away, and think better of it.",
      does: async () => {
        await press(`${STORY} [aria-label="Throw away"]`);
        await settled();
        await rest(1500);
        await key("Undo", ".slip");
      },
      hold: 2600,
    },
    {
      says: "This one you do mean. After a moment the way back is gone.",
      does: async () => {
        await press(UNDER);
        await settled();
        await rest(900);
        await press(`${STORY} [aria-label="Throw away"]`);
        await settled();
        await rest(1500);
        await gone(".slip");
      },
      hold: 1200,
    },
    {
      part: "A blank page",
      says: "Pull the paper down, and there is a blank page.",
      does: async () => {
        await head(PAPER);
        await push({ y: 250 });
      },
      touch: true,
      hold: 2600,
    },
  ],
};

// ── Looking back ─────────────────────────────────────────────────────────────

const BUSY = [
  "Snow. It makes the whole street hold its breath.",
  "The lift said goodbye to me.",
  "Someone has drawn a very good horse on the bus stop.",
  "Do pigeons know they live in a city?",
  "Soup again. No complaints.",
  "The new neighbour has a cello and, thank goodness, can play it.",
  "Lost a glove, found a better one.",
  "The moon was out at noon like it had forgotten to go home.",
];
const LONG =
  "The bakery has moved the good bread to the back, and everyone pretends not to have noticed. " +
  "You go in for one thing and come out having walked past all the others, which I suppose is the idea. " +
  "The girl at the till says it was the owner’s nephew, who has been to a course.\n\n" +
  "Today a man stood in front of the empty shelf by the door for a full minute, the way people stand in front of a house they used to live in. " +
  "Then he bought a plain roll and said thank you twice.\n\n" +
  "I bought two loaves. One was still warm, and I have not told anybody.";

const LOOKING: Journey = {
  name: "Looking back",
  about: "The papers of other days, a search, and the back page.",
  journal: "years",
  at: { view: "paper" },
  written: () => [
    ...today(),
    { body: LONG, at: day(2, 21, 40) },
    { body: "The hill, badly.", at: day(4, 23, 50), drawn: true },
    ...Array.from({ length: 30 }, (_, i) => ({
      body: BUSY[i % BUSY.length] as string,
      at: day(5, 7 + Math.floor(i / 2), (i % 2) * 30),
    })),
  ],
  moments: [
    {
      part: "The days before",
      says: "Yesterday’s paper lies beneath today’s.",
      does: () => press(`${PAPER} [data-beneath]`),
      hold: 3000,
    },
    {
      says: "And the one before that. Every weekday has its own colour.",
      does: () => before(),
      hold: 2600,
    },
    {
      says: "This was a day with a long story.",
      passed: nothing,
      does: async () => {
        await press(`${PAPER} .lead`);
        await settled();
        await rest(2400);
        await down(STORY, 420, 1700);
        await rest(900);
        await press(`${STORY} .top button`);
      },
      hold: 1400,
    },
    {
      part: "Further back",
      says: "Further back, one paper after another.",
      does: async () => {
        await before();
        await settled();
        await rest(1500);
        await before();
      },
      hold: 1800,
    },
    {
      says: "The Feed before this one had drawings. They are still here.",
      passed: nothing,
      does: async () => {
        await press(`${PAPER} .lead`);
        await settled();
        await rest(2200);
        await press(`${STORY} .top button`);
      },
      hold: 1200,
    },
    {
      says: "A day with thirty thoughts is a full page, and goes on in brief.",
      does: async () => {
        await before();
        await settled();
        await rest(1800);
        await down(PAPER, 900, 2600);
        await rest(1100);
        await head(PAPER);
      },
      hold: 900,
    },
    {
      says: "And two more, for all seven colours.",
      does: async () => {
        await before();
        await settled();
        await rest(1500);
        await before();
      },
      hold: 1800,
    },
    {
      says: "Swiped the other way, it goes forward again.",
      does: () => push({ x: -200 }),
      touch: true,
      hold: 1800,
    },
    {
      part: "All the papers",
      says: "The paper folds onto its place among the others.",
      does: async () => {
        await world({ kind: "years" });
        await key("Papers", PAPER);
      },
      hold: 2800,
    },
    {
      says: "Ten years of them.",
      does: async () => {
        await down(PAPERS, 26_000, 5200);
        await rest(1400);
      },
      hold: 700,
    },
    {
      says: "Any of them opens out of the pile, and goes back to it.",
      passed: nothing,
      does: async () => {
        const tiles = all(`${PAPERS} [data-day]`).filter((each) => {
          const { top, bottom } = each.getBoundingClientRect();
          return top > 200 && bottom < innerHeight - 160;
        });
        await press(tiles[Math.floor(tiles.length / 2)] as HTMLElement);
        await settled();
        await rest(2600);
        await key("Papers", PAPER);
      },
      hold: 2200,
    },
    {
      part: "A search",
      says: "Looking for something: it is found as you type.",
      does: async () => {
        await head(PAPERS);
        await write(`${PAPERS} input[type="search"]`, "rain", { ms: 170 });
      },
      hold: 2200,
    },
    {
      says: "There is a lot of it, so the rest comes when you ask.",
      passed: nothing,
      does: async () => {
        boardDown();
        (document.activeElement as HTMLElement | null)?.blur();
        const more = await named("Show more", PAPERS);
        await reach(more);
        await rest(600);
        await press(more);
      },
      hold: 1500,
    },
    {
      says: "Another word makes it fewer.",
      does: async () => {
        await head(PAPERS);
        await write(`${PAPERS} input[type="search"]`, " moon", { ms: 150 });
        await settled();
        await rest(900);
        (document.activeElement as HTMLElement | null)?.blur();
      },
      hold: 1700,
    },
    {
      says: "One is opened, and closed again where it was.",
      passed: nothing,
      does: async () => {
        await press(`${PAPERS} .hit`);
        await settled();
        await rest(2300);
        await press(`${STORY} .top button`);
      },
      hold: 1600,
    },
    {
      says: "Nothing at all mentions a giraffe.",
      does: async () => {
        await write(`${PAPERS} input[type="search"]`, "giraffe", { ms: 120, instead: true });
        await settled();
        (document.activeElement as HTMLElement | null)?.blur();
      },
      hold: 3200,
    },
    {
      part: "The back page",
      says: "The back page: your year as a crossword, and three clues.",
      does: () => key("Back page", PAPERS),
      hold: 5200,
    },
    {
      says: "The year before.",
      does: async () => press(await named("20", `${BACK} .back-top`)),
      hold: 4200,
    },
    {
      says: "A white square is a day you wrote. It opens.",
      passed: () => key("Front page", BACK),
      does: async () => {
        const grid = await there(".year-grid");
        for (const part of [0.31, 0.36, 0.42, 0.47, 0.53]) {
          const { width } = grid.getBoundingClientRect();
          await press(grid, { x: width * part, y: width * 0.27 });
          // (A black one is a day without a word, and does not open.)
          if (await comes(`${PAPER} .name`)) return;
        }
      },
      hold: 3200,
    },
    {
      says: "The paper turns over to its back, and again to today’s front.",
      does: async () => {
        await key("Back page", PAPER);
        await settled();
        await rest(3000);
        await key("Front page", BACK);
      },
      hold: 2200,
    },
    {
      part: "A day’s only thought",
      says: "You throw away the only thought of a day, and have it back.",
      does: async () => {
        await press(`${PAPER} [data-beneath]`);
        await settled();
        await rest(900);
        await press(`${PAPER} .lead`);
        await settled();
        await rest(700);
        await press(`${STORY} [aria-label="Throw away"]`);
        await settled();
        await rest(2600);
        await key("Undo", ".slip");
      },
      hold: 2600,
    },
    {
      part: "No such page",
      says: "A link from somewhere, older than the page it led to.",
      does: ({ leaves }) => {
        leaves();
        location.assign("/demo/paper/last-week");
      },
      hold: 4600,
    },
    {
      says: "There is a way out.",
      does: () => key("To the front page", LOST),
      hold: 2000,
    },
    {
      part: "Spilled ink",
      says: "A page can break. It takes only itself with it.",
      does: async () => {
        await toPaper();
        await key("Papers", PAPER);
        await settled();
        const { day } = (await there(`${PAPERS} [data-day]`, 2)).dataset;
        await spoil(await journal(), day as string, true);
        // (By its name: the list may have been built once more since, and what was found is not in it.)
        await press(`${PAPERS} [data-day="${day}"]`);
        await says("Somebody spilled the ink.");
      },
      hold: 5200,
    },
    {
      says: "You try again, and it is whole.",
      does: async () => {
        const day = location.pathname.split("/").at(-1) as string;
        await spoil(await journal(), day, false);
        await key("Try again", PAPER);
      },
      hold: 3000,
    },
  ],
};

// ── On the train ─────────────────────────────────────────────────────────────

const WRITTEN = [
  "The train has stopped in a field, and the field does not mind.",
  "Still the field.",
  "Somebody has started on their sandwiches. So it is official.",
];
const LEFT = "Nobody told me I had left.";
const aboard = () => [
  ...today(),
  {
    body: "Somebody has left one glove on every railing of the bridge. All of them left hands.",
    was: "Somebody has left one glove on every railing of the bridge.",
    at: lately(31),
  },
  { body: "The hill, badly.", drawn: true, at: day(1, 23, 50) },
];
const TRAIN: Journey = {
  name: "On the train",
  about: "No signal, a server that says no, and being signed out.",
  journal: "years",
  written: aboard,
  moments: [
    {
      part: "A slow start",
      says: "Hardly any signal, and the papers take a while to come. A cat reads meanwhile.",
      does: ({ leaves }) => {
        nextSlow(6400);
        leaves();
        location.assign("/demo/papers");
      },
      hold: 1800,
    },
    {
      says: "There they are. You are here to write, though.",
      does: toWrite,
      hold: 1200,
    },
    {
      part: "No signal",
      says: "A tunnel. The line breaks into dots, and it says once that there is no signal.",
      does: async () => {
        signal(false);
        await there(".no-signal");
      },
      hold: 1800,
    },
    {
      says: "You write all the same. What waits is counted.",
      does: () => print(WRITTEN[0] as string),
      hold: 2600,
    },
    { says: "And again.", does: () => print(WRITTEN[1] as string), hold: 2400 },
    {
      part: "A full phone",
      says: "The phone is full, too. The words stay on the page.",
      does: async () => {
        await write(".blank textarea", WRITTEN[2] as string);
        await rest(500);
        isFull();
        await press("[data-print]");
        await says("No room left");
      },
      hold: 3200,
    },
    { says: "With room again, they print.", does: () => press("[data-print]"), hold: 2400 },
    {
      part: "What has to wait",
      says: "In the paper, a ring marks what has not been sent.",
      does: toPaper,
      hold: 3800,
    },
    {
      says: "A first version that is only on your server has to wait for signal.",
      does: async () => {
        const id = (await (await journal()).idsOf(todayHere())).find(Boolean);
        let found: HTMLElement | undefined;
        for (const each of all(`${PAPER} [data-story]`)) {
          const row = await (await journal()).get(each.dataset.story as string);
          if (row && row.revision > 1) found = each;
        }
        await press(found ?? `${PAPER} [data-story="${id}"]`);
        await settled();
        await rest(900);
        await key("See the first version", STORY);
      },
      hold: 3600,
    },
    {
      says: "So does a drawing that was never looked at here.",
      does: async () => {
        await press(`${STORY} .top button`);
        await settled();
        await press(`${PAPER} [data-beneath]`);
      },
      hold: 3400,
    },
    {
      part: "Settings without signal",
      says: "The settings say what they cannot know just now.",
      does: async () => {
        await key("Papers", PAPER);
        await settled();
        await key("Settings", PAPERS);
        await settled();
        await row("Devices");
      },
      hold: 3200,
    },
    {
      says: "Signing out now would lose what was not sent, and it says so.",
      does: async () => {
        await key("Sign out here", PAGE);
        await rest(3200);
        await key("Stay", ASKS);
      },
      hold: 900,
    },
    {
      says: "Everywhere else is out of reach.",
      does: async () => {
        await key("Sign out everywhere", PAGE);
        await rest(2300);
        await key("Sign out", ASKS);
        await says("Nothing was signed out");
      },
      hold: 900,
    },
    {
      says: "Tokens are the server’s, too.",
      does: async () => {
        await back();
        await settled();
        await row("API tokens");
        await settled();
        const said = await there(`${PAGE} .note`);
        await rest(700);
        await reach(said);
        await rest(1900);
        await key("Make a token", PAGE);
        await says("The token could not be made");
      },
      hold: 2600,
    },
    {
      says: "And the wire says that it is cut.",
      does: async () => {
        await back();
        await settled();
        await row("Connection");
        await settled();
        await rest(1800);
        await reach(await there(`${PAGE} .facts`));
      },
      hold: 2600,
    },
    {
      says: "Back to the page you were on.",
      does: async () => {
        await back();
        await settled();
        await press(`${SETTINGS} .top button`);
        await settled();
        await toWrite();
      },
      hold: 1600,
    },
    {
      part: "Signal again",
      says: "Out of the tunnel. Ink runs along the line as all are sent.",
      does: async () => {
        signal(true);
        await there(".slip[data-dot=good]");
      },
      hold: 4400,
    },
    {
      says: "There is signal, but your server does not answer. It keeps trying.",
      does: async () => {
        await gone(".slip");
        await happens("stumbles");
        await there(".slip[data-dot=lost]");
      },
      hold: 3000,
    },
    {
      says: "It is back. Whoever cannot wait asks at once.",
      does: async () => {
        void happens("recovers");
        await key("Try now", ".slip");
        await there(".slip[data-dot=good]");
      },
      hold: 2600,
    },
    {
      part: "Refused",
      says: "This one your server will not take. It is not lost.",
      does: async () => {
        await happens("refuses");
        await print("This one is too good for a database.");
        await there(".slip");
      },
      hold: 3000,
    },
    {
      says: "It says why. You can take a copy.",
      does: async () => {
        await key("Look", ".slip");
        await settled();
        await rest(2400);
        await key("Copy", STORY);
      },
      hold: 2400,
    },
    {
      says: "Or change it, and it is sent again.",
      does: async () => {
        await key("Edit", STORY);
        await settled();
        await write(`${STORY} textarea`, " Almost.");
        await key("Print the correction", STORY);
      },
      hold: 3000,
    },
    {
      part: "Signed out",
      says: "You were signed out from another device. What you write waits.",
      does: async () => {
        await press(`${STORY} .top button`);
        await settled();
        await happens("signs out");
        await toWrite();
        await settled();
        await print(LEFT);
        await there(".slip");
      },
      hold: 3000,
    },
    {
      says: "You want to sign in, and there is another tunnel.",
      does: async () => {
        server.slow = 900;
        await key("Sign in", ".slip");
        signal(false);
        await says("There is no signal to sign in with.");
        server.slow = 140;
      },
      hold: 2600,
    },
    {
      says: "Out of it, you sign in again. Wrong the first time.",
      does: async () => {
        signal(true);
        await there(".lock-sheet .keys:not([data-resting])");
        await settled();
        await rest(1200);
        server.slow = 900;
        await code("123465", ".lock-sheet");
        await says("Not that one.");
        server.slow = 140;
      },
      hold: 1800,
    },
    {
      says: "Right. The page opens out of the squares.",
      does: async ({ leaves }) => {
        const mine = [...WRITTEN, "This one is too good for a database. Almost.", LEFT];
        leaves({
          written: [...aboard(), ...mine.map((body, i) => ({ body, at: lately(6 - i) }))],
        });
        await code(CODE, ".lock-sheet");
      },
      hold: 2600,
    },
    { says: "Everything is there.", does: toPaper, hold: 3600 },
  ],
};

// ── Another device ───────────────────────────────────────────────────────────

const OTHER: Journey = {
  name: "Another device",
  about: "A new phone, and two devices writing the same paper.",
  journal: "arriving",
  ready: async ({ over }) => {
    server.fails = 3;
    await over("sign in");
  },
  moments: [
    {
      part: "A new phone",
      says: "A new phone. Two wrong tries too many, and it takes none for a while.",
      does: async () => {
        await rest(900);
        await code("111111", ".lock-sheet");
        await says("Not that one.");
        await settled();
        await rest(900);
        await code("222222", ".lock-sheet");
        await says("Too many tries");
      },
      hold: 3400,
    },
    {
      says: "Half a minute later, the right one.",
      does: async ({ leaves, isPassing }) => {
        server.until = 0;
        forward(31_000);
        await there(".lock-sheet .keys:not([data-resting])");
        await rest(900);
        // (Nobody waits for the press who is not going to look at it.)
        leaves(isPassing() ? { journal: "years" } : undefined);
        await code(CODE, ".lock-sheet");
      },
      hold: 400,
    },
    {
      part: "The press",
      says: "Ten years come off the press. You could write meanwhile.",
      passed: async () => {
        // (It may be running already, for whoever goes on from it, or be about to: until all of the
        // journal is here, nothing that comes from the iPad is told of.)
        await gone('.stage:not([data-sync="done"])');
        await gone(".first-sheet");
        await toPaper();
      },
      does: async () => {
        await there(".first-sheet");
        await gone(".first-sheet");
      },
      hold: 3000,
    },
    {
      part: "Both devices write",
      says: "You write on the iPad. It says so here, and moves nothing.",
      does: async () => {
        await happens("one more");
        await there(".slip");
      },
      hold: 2800,
    },
    { says: "You let it in.", does: () => key("Show", ".slip"), hold: 3000 },
    {
      says: "One is thrown away there.",
      does: async () => {
        await elsewhere([{ kind: "thought.delete", id: (await leading()).id }]);
        await there(".slip");
        await settled();
        await rest(2200);
        await key("Show", ".slip");
      },
      hold: 2600,
    },
    {
      part: "The same story twice",
      says: "The same story is edited on both, at the same moment.",
      does: async () => {
        const { id, body, revision } = await leading();
        await press(`${PAPER} .lead`);
        await settled();
        await rest(700);
        await key("Edit", STORY);
        await settled();
        await write(`${STORY} textarea`, " That is what this one says.");
        await key("Print the correction", STORY);
        await press(`${STORY} .top button`);
        await settled();
        // (Written on the iPad before it had heard of this one.)
        await elsewhere([
          {
            kind: "thought.edit",
            id,
            base_revision: revision,
            changes: { body: `${body} That is what the iPad says.` },
          },
        ]);
        await says("Changed on two devices.");
      },
      hold: 3000,
    },
    {
      says: "You look. Both are kept.",
      does: async () => {
        await key("Look", ".slip");
        await settled();
        await rest(1200);
        await key("See the first version", STORY);
        await settled();
      },
      hold: 4200,
    },
    {
      part: "Places and night",
      says: "On the iPad, a place gets another name. It has it here at once.",
      does: async () => {
        await press(`${STORY} .top button`);
        await settled();
        await press(`${PAPER} [data-beneath]`);
        await settled();
        await rest(1200);
        const { place_id } = await leading();
        if (place_id) await elsewhere([{ kind: "place.rename", id: place_id, name: "Home" }]);
      },
      hold: 3000,
    },
    {
      says: "Day and night are switched there, and here with it.",
      does: async () => {
        ({ theme: worn } = await (await journal()).settings());
        const isNight = (await there(".stage")).dataset.theme === "night";
        await elsewhere([{ kind: "settings.set", changes: { theme: isNight ? "day" : "night" } }]);
      },
      hold: 3000,
    },
    {
      says: "And back again.",
      does: async () => {
        await elsewhere([{ kind: "settings.set", changes: { theme: worn } }]);
      },
      hold: 2200,
    },
    {
      part: "Devices",
      says: "Places are switched on on the iPad. This phone has to be allowed by itself.",
      does: async () => {
        await key("Papers", PAPER);
        await settled();
        await key("Settings", PAPERS);
        await settled();
        await rest(1200);
        await elsewhere([{ kind: "settings.set", changes: { place: true } }]);
        await says("On, on your other devices");
      },
      hold: 3000,
    },
    {
      says: "All your devices, from a server that takes its time.",
      does: async () => {
        server.slow = 2600;
        await row("Devices");
        await there(`${PAGE} .list:not(.pressed)`);
        server.slow = 140;
      },
      hold: 2400,
    },
    {
      says: "The old laptop is signed out.",
      does: async () => {
        await key("Sign out: Old laptop", PAGE);
        await rest(2400);
        await key("Sign out", ASKS);
      },
      hold: 2600,
    },
    {
      says: "Everywhere, this phone too.",
      does: async () => {
        await key("Sign out everywhere", PAGE);
        await rest(2600);
        await key("Sign out", ASKS);
        await there(".lock-sheet");
      },
      hold: 2600,
    },
  ],
};

// ── The settings ─────────────────────────────────────────────────────────────

const ROWS = `date,text,place
2020-05-01T08:10:00Z,"Coffee, then rain.",Porto
2020-05-02T12:00:00Z,A row with a place.,Porto
not a day,This one cannot be read.,
`;
const chooseFile = async (...chosen: File[]) => {
  // (It is off while a file is read or brought in: one that is chosen then loses its page to the other.)
  const field = (await there(`${PAGE} input[type="file"]:enabled`)) as HTMLInputElement;
  await reach(field);
  // (The phone's own list of files is the phone's.)
  const files = new DataTransfer();
  if (chosen.length === 0) chosen.push(new File([ROWS], "notes.csv", { type: "text/csv" }));
  for (const file of chosen) files.items.add(file);
  field.files = files.files;
  field.dispatchEvent(new Event("change", { bubbles: true }));
};
/** Brings in what was read, and waits until it is in: its answer clears what is read after it. */
const bringIn = async () => {
  await key("Bring them in", PAGE);
  await gone(`${PAGE} [role="group"]`);
};
const MINE: Journey = {
  name: "Making it yours",
  about: "Every setting: place, weather, the lock, tokens, files, names.",
  journal: "years",
  at: { view: "papers" },
  written: () => [
    ...today(),
    { body: "Note to self: the blue one. (Which blue one?)", at: day(1, 18, 5), thrown: true },
    { body: "Reply to the thing about the thing.", at: day(3, 9, 12), thrown: true },
  ],
  ready: () => {
    whereabouts.refuse = true;
  },
  moments: [
    {
      part: "Night, place and weather",
      says: "The settings are behind the papers.",
      does: () => key("Settings", PAPERS),
      hold: 2600,
    },
    {
      says: "Day and night spread from the switch. And back again.",
      does: async () => {
        await row("Night edition");
        await settled();
        await rest(2400);
        await row("Night edition");
      },
      hold: 1600,
    },
    {
      says: "Each thought can say where it was. The phone has to allow it.",
      does: async () => {
        await row("Say where I am");
        await says("This device would not say");
      },
      hold: 3000,
    },
    {
      says: "Now it does. The weather, too.",
      does: async () => {
        whereabouts.refuse = false;
        await row("Say where I am");
        await rest(1800);
        await row("Note the weather");
      },
      hold: 1500,
    },
    {
      part: "A new passcode",
      says: "The lock is off until you want it.",
      does: () => row("Lock"),
      hold: 2200,
    },
    {
      says: "How soon it asks is up to you.",
      does: async () => {
        await row("Passcode");
        await settled();
        await rest(1500);
        await choose(`${PAGE} select`, "0");
      },
      hold: 1800,
    },
    {
      says: "A new passcode. It asks for the one you have, and you slip.",
      does: async () => {
        await key("Change it", PAGE);
        await settled();
        await rest(800);
        await code("654321", PAGE);
        await says("Not that one.");
        await settled();
        await rest(700);
        await code(CODE, PAGE);
        await says("Six digits, or more");
        await settled();
      },
      hold: 900,
    },
    {
      says: "Longer, if you like: each press is one more square.",
      does: async () => {
        await key("Longer", PAGE);
        await rest(260);
        await key("Longer", PAGE);
        await rest(700);
        await code(NEW_CODE, PAGE);
        await says("Once more");
        await settled();
      },
      hold: 800,
    },
    {
      says: "Once more, and it is changed.",
      does: async () => {
        await code(NEW_CODE, PAGE);
        await there(".slip");
      },
      hold: 2800,
    },
    {
      says: "A passkey, too: then a look at the phone is enough. The first try fails.",
      does: async () => {
        server.troubles = ["passkey"];
        await key("Add a passkey", PAGE);
        await says("It could not be added");
        await rest(2600);
        await key("Add a passkey", PAGE);
        await named("Remove: ", PAGE);
      },
      hold: 2600,
    },
    {
      part: "The lock",
      says: "You look at another app. This is all that one sees of Feed.",
      does: async () => {
        document.documentElement.dataset.cover = "";
        await rest(2600);
      },
      hold: 300,
    },
    {
      says: "Back again, it is locked.",
      does: async ({ lock }) => {
        lock();
        await there(".lock-sheet .keys");
        delete document.documentElement.dataset.cover;
      },
      hold: 2200,
    },
    {
      says: "Wrong. Too many of those, and it waits.",
      does: async () => {
        updateLock({ fails: 3 });
        await code("11111111", ".lock-sheet");
        await says("Not that one.");
        await settled();
        await rest(900);
        await code("22222222", ".lock-sheet");
        await says("Too many tries");
      },
      hold: 3200,
    },
    {
      says: "Half a minute later: right. You are where you were.",
      does: async () => {
        updateLock({ until: 0, fails: 0 });
        forward(31_000);
        await there(".lock-sheet .keys:not([data-resting])");
        await rest(900);
        await code(NEW_CODE, ".lock-sheet");
        await gone(".lock-sheet");
      },
      hold: 2200,
    },
    {
      says: "In a tunnel. The passcode was changed on the iPad, and this phone cannot know it yet.",
      does: async ({ lock }) => {
        signal(false);
        updateLock({ stale: true });
        lock();
        await there(".lock-sheet .keys:not([data-resting])");
        await rest(900);
        await code("13571357", ".lock-sheet");
        await says("It needs signal once");
      },
      hold: 2800,
    },
    {
      says: "The passkey opens it all the same.",
      does: async () => {
        await settled();
        await key("Use a passkey", ".lock-sheet");
        await gone(".lock-sheet");
      },
      hold: 1800,
    },
    {
      says: "An older Feed had words for a passcode. They let you in this once.",
      does: async ({ lock }) => {
        signal(true);
        passcode.now = OLD_WORDS;
        updateLock({
          stale: false,
          verifier: await makeVerifier(OLD_WORDS),
          shape: { kind: "phrase", length: null },
        });
        lock();
        await write(".lock-sheet .phrase input", OLD_WORDS, { ms: 90 });
        await rest(500);
        const typed = await there(".lock-sheet .phrase input");
        (typed.closest("form") as HTMLFormElement).requestSubmit();
        await says("Feed opens with digits from now on");
      },
      hold: 2600,
    },
    {
      says: "From here on it is digits.",
      does: async () => {
        await code(CODE, ".renewing-sheet");
        await says("Once more");
        await settled();
        await rest(500);
        await code(CODE, ".renewing-sheet");
        await gone(".renewing-sheet");
      },
      hold: 1800,
    },
    {
      says: "The passkey goes again, and so does the lock.",
      does: async () => {
        await key("Remove: ", PAGE);
        await rest(2200);
        await key("Remove it", ASKS);
        await rest(900);
        passcode.now = CODE;
        updateLock({
          after: null,
          verifier: await makeVerifier(CODE),
          shape: { kind: "digits", length: CODE.length },
        });
        await head(PAGE);
        await choose(`${PAGE} select`, "never");
      },
      hold: 1800,
    },
    {
      part: "API tokens",
      says: "Your iPhone app asks for two things: the address, and a token.",
      does: async () => {
        if (location.pathname.endsWith("/passcode")) await back();
        await settled();
        await row("API tokens");
        await settled();
        await rest(1700);
        await write(`${PAGE} #token-name`, "Action button", { ms: 90 });
        (document.activeElement as HTMLElement | null)?.blur();
        await rest(400);
        await key("Make a token", PAGE);
        await there(".made");
      },
      hold: 2800,
    },
    {
      says: "It is shown this once. Each of the two has a key that copies it.",
      does: async () => {
        await key("Copy: Address", PAGE);
        await rest(700);
        await key("Copy: Token", PAGE);
      },
      hold: 2000,
    },
    {
      says: "One is stopped. It asks first, and ink runs until that is done.",
      does: async () => {
        await key("Stop it: Kitchen button", PAGE);
        await rest(2400);
        server.slow = 1100;
        await key("Stop it", ASKS);
        await there(`${PAGE} [data-waits]`);
        await gone(`${PAGE} [data-waits]`);
        server.slow = 140;
      },
      hold: 1800,
    },
    {
      says: "How a Shortcut writes for you has a page of its own.",
      does: async () => {
        await back();
        await settled();
        await row("Write from anywhere");
        await settled();
        await rest(1500);
        await down(PAGE, 760, 3000);
        await rest(1200);
      },
      hold: 700,
    },
    {
      part: "Files",
      says: "Everything can be taken out, as files that read without Feed.",
      passed: async () => {
        await back();
        await settled();
        await row("Bring in and take out");
      },
      does: async () => {
        await back();
        await settled();
        await row("Bring in and take out");
        await settled();
        await rest(1300);
        await key("Export everything", PAGE);
        await named("Save feed-", PAGE);
      },
      hold: 2800,
    },
    {
      says: "Not every file is one it can read. It says so.",
      passed: nothing,
      does: async () => {
        await chooseFile(new File(["%PDF-1.4"], "soup.pdf"));
        await says("this is none of them");
        await rest(3200);
        await key("Leave it", PAGE);
      },
      hold: 900,
    },
    {
      says: "And brought in. You see what is in it first, and can leave it.",
      does: async () => {
        await chooseFile();
        await there(`${PAGE} [role="group"]`);
        await settled();
        await rest(1800);
        await key("Leave it", PAGE);
        await settled();
        await rest(900);
        await chooseFile();
        await there(`${PAGE} [role="group"]`);
        await settled();
        await rest(700);
        await choose(`${PAGE} [role="group"] select`, "-1", 2);
        await settled();
        await rest(1000);
        await key("1 thing could not be read", PAGE);
        await rest(2200);
      },
      hold: 500,
    },
    { says: "In they come.", does: bringIn, hold: 2600 },
    {
      says: "The same file a second time adds nothing.",
      does: async () => {
        await chooseFile();
        await there(`${PAGE} [role="group"]`);
        await settled();
        await rest(1000);
        await bringIn();
      },
      hold: 2400,
    },
    {
      says: "A folder of notes can be one thought for each.",
      does: async () => {
        await chooseFile(
          new File(["The lift said good morning.\n\nI said it back."], "2020-05-04.md"),
          new File(["The lift said nothing.\n\nI said it anyway."], "2020-05-05.md"),
        );
        const each = await there(`${PAGE} [aria-label="One thought in each file"]`);
        await settled();
        await rest(1100);
        await press(each);
        await settled();
        await rest(2200);
        await key("Leave it", PAGE);
      },
      hold: 900,
    },
    {
      part: "Thrown away",
      says: "What you threw away waits for thirty days. One is brought back.",
      does: async () => {
        await back();
        await settled();
        await row("Thrown away");
        await settled();
        await rest(1900);
        await key("Bring back", PAGE);
      },
      hold: 1500,
    },
    {
      says: "One goes for good. That asks first, too.",
      does: async () => {
        await key("Delete for good", PAGE);
        await rest(2400);
        await key("Delete it", ASKS);
      },
      hold: 2800,
    },
    {
      part: "Places",
      says: "A place can have your own name.",
      does: async () => {
        await back();
        await settled();
        await row("Places");
        await settled();
        await rest(1500);
        await key("Rename: ", PAGE);
        await rest(700);
        await write(`${PAGE} .one-line input`, "Home", { ms: 150, instead: true });
        await key("Keep", PAGE);
      },
      hold: 1900,
    },
    {
      says: "Or a name stays, and where it is is forgotten.",
      does: async () => {
        await press(all(`${PAGE} [aria-label^="Rename: "]`)[1] as HTMLElement);
        await settled();
        await rest(1100);
        await key("Forget where it is", PAGE);
        await rest(2400);
        await key("Forget it", ASKS);
      },
      hold: 2000,
    },
    {
      says: "Closer names ask a map, if you allow it.",
      does: async () => {
        await head(PAGE);
        await key("Closer names", PAGE);
      },
      hold: 1500,
    },
    {
      says: "The rest of the settings, down to which Feed this is, and which your server has.",
      does: async () => {
        server.version = NEXT_VERSION;
        await back();
        await settled();
        await down(SETTINGS, 900, 2200);
        await rest(1200);
        await row("About");
      },
      hold: 3000,
    },
    {
      says: "Back on the blank page: it knows that you are at home.",
      does: async () => {
        await back();
        await settled();
        await press(`${SETTINGS} .top button`);
        await settled();
        await toWrite();
      },
      hold: 3400,
    },
  ],
};

// ── The connection ───────────────────────────────────────────────────────────

const keysOfTest = () => there(`${PAGE} .checks + .two-lines + .two-keys`);
const testIt = async (name = "Test it") => {
  await reach(await keysOfTest());
  await key(name, PAGE);
};
const WIRE: Journey = {
  name: "Your Supabase",
  about: "What goes over the wire, and what to do when it doesn’t.",
  journal: "years",
  at: { view: "settings" },
  written: today,
  moments: [
    {
      part: "The wire",
      says: "Everything that goes between this phone and your Supabase.",
      does: () => row("Connection"),
      hold: 4200,
    },
    {
      says: "A busy minute: ink on the wire, a column for each answer.",
      does: async () => {
        for (let i = 0; i < 4; i++) {
          void happens("one more");
          await rest(1200);
        }
        await down(PAGE, 330, 1500);
        for (let i = 0; i < 4; i++) {
          void happens("one more");
          await rest(1200);
        }
        await head(PAGE);
      },
      hold: 1500,
    },
    {
      part: "No signal",
      says: "The signal goes.",
      does: () => signal(false),
      hold: 3800,
    },
    { says: "And comes back.", does: () => signal(true), hold: 3400 },
    {
      part: "No answer",
      says: "Your Supabase stops answering.",
      does: async () => {
        for (let i = 0; i < 4; i++) {
          await happens("stumbles");
          await rest(1200);
        }
      },
      hold: 2400,
    },
    {
      says: "Then it is itself again. What went wrong is written down below.",
      does: async () => {
        await happens("recovers");
        await rest(2600);
        await down(PAGE, 5000, 3600);
        await rest(1500);
      },
      hold: 900,
    },
    {
      says: "It is your own server that can be away, too. It says which of the two.",
      does: async () => {
        await head(PAGE);
        await back();
        await settled();
        server.away = true;
        await row("Connection");
        await says("Your server does not answer.");
      },
      hold: 3200,
    },
    {
      part: "The test",
      says: "It is back. One key tests all of it.",
      does: async () => {
        server.away = false;
        await testIt();
        await says("All of it works.");
      },
      hold: 2400,
    },
    {
      says: "And one copies a report, for whoever is asked for help.",
      does: async () => {
        await testIt("Copy a report");
        await says("The report is copied");
      },
      hold: 2200,
    },
    {
      says: "When a key is no longer good, it says so.",
      does: async () => {
        server.wrong = "service";
        await testIt();
        await says("was refused");
      },
      hold: 3200,
    },
    {
      says: "Or when live updates are off.",
      does: async () => {
        server.wrong = "live";
        await testIt();
        await says("does not tell of changes");
        server.wrong = undefined;
      },
      hold: 3200,
    },
    {
      part: "The tables",
      says: "After an update its tables may be behind. It catches up.",
      does: async () => {
        server.behind = 2;
        await testIt("Update the tables");
        await says("were made to the tables");
        await rest(2200);
        await testIt("Update the tables");
        await says("up to date already");
      },
      hold: 2400,
    },
    {
      says: "Where the server has no way in, you do it by hand.",
      does: async () => {
        Object.assign(server, { behind: 1, byItself: false, troubles: ["tables", "tables"] });
        await testIt("Update the tables");
        const script = await there(`${PAGE} .coupon`);
        await settled();
        await reach(script);
        await rest(2300);
        await key("Copy it", PAGE);
      },
      hold: 1700,
    },
    {
      says: "It looks again. Not yet. And now it is.",
      does: async () => {
        await testIt("Check again");
        await says("Run the SQL again");
        await rest(2400);
        await testIt("Check again");
        await says("made to the tables");
        server.byItself = true;
      },
      hold: 2600,
    },
    {
      part: "An alarm",
      says: "What was left on by mistake on the server is an alarm.",
      does: async () => {
        await head(PAGE);
        await back();
        await settled();
        server.reset = true;
        await row("Connection");
        await settled();
        const alarm = await there(`${PAGE} .alarm`);
        await rest(700);
        await reach(alarm);
      },
      hold: 3600,
    },
  ],
};

// ── By night ─────────────────────────────────────────────────────────────────

const NIGHT: Journey = {
  name: "By night",
  about: "The same Feed on dark paper.",
  journal: "years",
  night: true,
  written: today,
  moments: [
    {
      part: "Writing",
      says: "It is late, and you write.",
      does: () => print("The street is so quiet that the traffic lights sound busy."),
      hold: 2400,
    },
    { says: "The night edition.", does: toPaper, hold: 3600 },
    {
      part: "A story",
      says: "A story, corrected.",
      does: async () => {
        await press(`${PAPER} .lead`);
        await settled();
        await rest(1500);
        await key("Edit", STORY);
        await settled();
        await write(`${STORY} textarea`, " They are.");
        await key("Print the correction", STORY);
      },
      hold: 2400,
    },
    {
      says: "Thrown away, and had back.",
      does: async () => {
        await press(`${STORY} [aria-label="Throw away"]`);
        await settled();
        await rest(1500);
        await key("Undo", ".slip");
      },
      hold: 2200,
    },
    {
      part: "The papers",
      says: "Yesterday, and the seven colours by night.",
      does: async () => {
        await press(`${PAPER} [data-beneath]`);
        for (let i = 0; i < 6; i++) {
          await settled();
          await rest(1500);
          await before();
        }
      },
      hold: 1600,
    },
    {
      says: "The papers.",
      does: async () => {
        await world({ kind: "years" });
        await key("Papers", PAPER);
      },
      hold: 2800,
    },
    {
      says: "A search, and one that finds nothing.",
      does: async () => {
        await write(`${PAPERS} input[type="search"]`, "moon", { ms: 130 });
        await settled();
        await rest(1900);
        await write(`${PAPERS} input[type="search"]`, "giraffe", { ms: 110, instead: true });
        await settled();
        (document.activeElement as HTMLElement | null)?.blur();
      },
      hold: 2600,
    },
    {
      part: "The back page",
      says: "The back page.",
      does: () => key("Back page", PAPERS),
      hold: 4400,
    },
    {
      part: "Settings",
      says: "The settings.",
      does: async () => {
        await key("Papers", BACK);
        await settled();
        await key("Settings", PAPERS);
      },
      hold: 2400,
    },
    {
      says: "The wire.",
      does: async () => {
        await row("Connection");
        await settled();
        for (let i = 0; i < 3; i++) {
          void happens("one more");
          await rest(1100);
        }
      },
      hold: 1200,
    },
    {
      says: "A token, and one that is stopped.",
      does: async () => {
        await back();
        await settled();
        await row("API tokens");
        await settled();
        await rest(900);
        await key("Make a token", PAGE);
        await there(".made");
        await rest(1600);
        await key("Stop it: My Shortcut", PAGE);
        await rest(2000);
        await key("Stop it", ASKS);
      },
      hold: 2600,
    },
    {
      part: "The lock",
      says: "Locked, and opened.",
      does: async ({ lock }) => {
        updateLock({ after: 0 });
        lock();
        await there(".lock-sheet .keys");
        await settled();
        await rest(1900);
        await code(CODE, ".lock-sheet");
        await gone(".lock-sheet");
      },
      hold: 2000,
    },
    {
      part: "Morning",
      says: "It gets light.",
      does: async () => {
        await back();
        await settled();
        await head(SETTINGS);
        await row("Night edition");
      },
      hold: 3000,
    },
  ],
};
const FIRST_NIGHT: Journey = {
  name: "A first night",
  about: "Setting up, and a new phone, in the dark.",
  journal: "empty",
  night: true,
  ready: async ({ over }) => {
    Object.assign(server, { stage: "connect", troubles: [], isLost: true });
    await over("setup");
  },
  moments: [
    {
      part: "A lost secret",
      says: "The server lost the secret it kept your keys with. It says so.",
      hold: 4200,
    },
    {
      says: "It has been given the keys itself, so there is nothing to type.",
      does: async () => {
        await key("Connect", SETUP);
        await there(`${SETUP} .keys`);
      },
      hold: 1500,
    },
    {
      part: "A passcode",
      says: "A passcode, twice. And a passkey beside it.",
      does: async () => {
        await code(CODE, SETUP);
        await says("Once more");
        await settled();
        await rest(500);
        await code(CODE, SETUP);
        await key("Add a passkey", SETUP);
        await there(`${SETUP} [aria-label="Note the weather"]`);
      },
      hold: 1600,
    },
    {
      says: "Neither of the two, this time. Then the first edition.",
      does: async ({ leaves }) => {
        leaves();
        await key("Print the first edition", SETUP);
      },
      hold: 2200,
    },
    { part: "Nothing yet", says: "Nothing in the paper.", does: toPaper, hold: 3200 },
    { says: "No papers.", does: () => key("Papers", PAPER), hold: 3200 },
    {
      says: "No places and nothing thrown away.",
      does: async () => {
        await key("Settings", PAPERS);
        await settled();
        await row("Places");
        await settled();
        await reach(await there(`${PAGE} .note`));
        await rest(2600);
        await back();
        await settled();
        await row("Thrown away");
        await settled();
        await rest(2200);
        await back();
        await settled();
        await press(`${SETTINGS} .top button`);
      },
      hold: 700,
    },
    { says: "No crossword yet.", does: () => key("Back page", PAPERS), hold: 3600 },
    {
      part: "A new phone",
      says: "And a new phone, bringing ten years in.",
      does: async ({ over, leaves }) => {
        await over("sign in");
        await settled();
        await rest(1500);
        leaves({ journal: "arriving" });
        await code(CODE, ".lock-sheet");
      },
      hold: 400,
    },
    {
      says: "The press runs at night as well.",
      does: async () => {
        await there(".first-sheet");
        await gone(".first-sheet");
      },
      hold: 3200,
    },
  ],
};

export const JOURNEYS: Journey[] = [
  NEW,
  ORDINARY,
  LOOKING,
  TRAIN,
  OTHER,
  MINE,
  WIRE,
  NIGHT,
  FIRST_NIGHT,
];
