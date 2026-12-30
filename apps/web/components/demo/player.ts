// Plays the journeys (spec 18). A journey is a list of moments that are done one after another, each
// by the hand and on the page there is. It goes on over the pages it leaves: where it is, is kept in
// the tab. To get to a part in the middle, everything before it is really done, at once and under a
// sheet with the part's name; going back is the same, from the beginning.
import { flushSync } from "react-dom";
import { setPace } from "@feed/press";
import { journal } from "@/lib/client/journal";
import { applyTheme, type Theme } from "@/lib/client/theme";
import { hold, real, rush, watched, wind } from "@/lib/demo/clock";
import { hideCard, JOURNEY, keepBar, showCard } from "@/lib/demo/door";
import { server } from "@/lib/demo/server";
import { freshLock, nextJournal, nextWritten, signal, whereabouts, world } from "@/lib/demo/world";
import { addressOf } from "@/lib/edition/address";
import { isWide, lift, minding, noHand, paced, quick, rest, settled } from "./hand";
import { type Hands, type Journey, JOURNEYS, type Moment } from "./journeys";
import {
  goesBack,
  HOLD_MS,
  lengthsOf,
  type Measure,
  measure,
  type Part,
  partOf,
  partsOf,
  readingTime,
} from "./parts";

/** Where a journey is, for the page after this one. */
interface At {
  journey: number;
  moment: number;
  /** It is on its way to this moment, and nothing before it is looked at. */
  goal?: number;
  /** When the sheet was laid over the page, and when a jump was asked for. */
  since?: number;
  asked?: number;
  /** The page is being opened anew for it. One that is loaded without that was loaded by the viewer. */
  opens?: boolean;
  /** How long the moment that left the last page had gone on by then, and when it left. */
  spent?: number;
  left?: number;
  /** The viewer's own: every journey is seen in it, but for those that are of the night. */
  theme: Theme;
  /** What could not be done, and how long each moment took: a test looks here. */
  missed: string[];
  took: number[];
}
const readAt = () => JSON.parse(sessionStorage.getItem(JOURNEY) ?? "null") as At | null;
const keepAt = (change: Partial<At>) =>
  sessionStorage.setItem(JOURNEY, JSON.stringify({ ...readAt(), ...change }));
/** What a journey could not do and how long it took, once it has come to its end. */
const OVER = "fd-demo-over-";
/** How long each jump took, from the press to where it goes on. */
const JUMPS = "fd-demo-jumps";
/** Where the last one was stopped. */
const LEFT = "fd-demo-left";
export interface Left {
  journey: number;
  part: number;
}
export const lastLeft = () => JSON.parse(sessionStorage.getItem(LEFT) ?? "null") as Left | null;

/** The sheet lies there for so long at least: a part's name is read faster than a journey's. */
const PART_MS = 700;
const JOURNEY_MS = 1900;
/** The sheet is there, or gone. */
const FADE_MS = 220;
const reallyRest = (ms: number) => new Promise<void>((done) => real.setTimeout(done, ms));

export interface Playing {
  journey: number;
  moment: number;
  /** It stands still. */
  held: boolean;
  /** It is on its way somewhere, under a sheet. */
  going: boolean;
}

let playing: Playing | undefined;
let listeners: (() => void)[] = [];
let cuts: { parts: Part[]; measured: Measure } = {
  parts: [],
  measured: { ends: [], far: () => 0, into: () => 0 },
};
/** Counts what was started: one that is no longer the last stops at its next step. */
let turn = 0;
/** When the moment that is on began, on the journey's own clock. */
let began = 0;
let goal: number | undefined;
let unwind: (() => void) | undefined;
let hands: Pick<Hands, "give" | "lock" | "over"> | undefined;

const now = (change: Partial<Playing> | undefined) => {
  playing = change && ({ ...playing, ...change } as Playing);
  for (const each of listeners) each();
};
const cut = (journey: number) => {
  const { name, moments } = JOURNEYS[journey] as Journey;
  const parts = partsOf(moments, isWide());
  cuts = { parts, measured: measure(parts, lengthsOf(name, moments, isWide())) };
};
const spent = () => (playing?.going ? 0 : (watched() - began) / quick());

export const player = {
  /** Whoever wants to know when something about it has changed. */
  listen(to: () => void): () => void {
    listeners.push(to);
    return () => {
      listeners = listeners.filter((each) => each !== to);
    };
  },
  now: () => playing,
  parts: () => cuts.parts,
  ends: () => cuts.measured.ends,
  /** How far it is just now, from 0 to 1. */
  far: () => (playing ? cuts.measured.far(player.at(), spent()) : 0),
  /** The moment that is on, or that it is on its way to. */
  at: () => goal ?? playing?.moment ?? 0,
  part: () => partOf(cuts.parts, player.at()),
  /** Whether going back goes to the one before, and does not begin this one again. */
  isEarly: (what: "part" | "journey") => {
    if (!playing) return true;
    return (what === "part" || player.part() === 0) && goesBack(player.into());
  },
  into: () => (playing ? cuts.measured.into(player.at(), spent()) : 0),

  /** Begins one, from its beginning or from one of its parts. */
  start(journey: number, part = 0): void {
    sessionStorage.removeItem(LEFT);
    const theme =
      readAt()?.theme ?? ((document.documentElement.dataset.theme ?? "system") as Theme);
    cut(journey);
    void begin(journey, theme, part > 0 ? cuts.parts[part]?.moments[0] : undefined);
  },
  /** Goes to a part of this one. */
  goTo(part: number): void {
    const was = readAt();
    const to = cuts.parts[part]?.moments[0];
    if (!playing || !was || to === undefined) return;
    if (to === 0 || to <= playing.moment)
      return void begin(playing.journey, was.theme, to === 0 ? undefined : to);
    // It is further on: what is between is done from here.
    layCard(playing.journey, to);
    keepAt({ goal: to, since: real.date(), asked: real.date() });
    if (goal !== undefined) goal = to;
    else {
      goal = to;
      const mine = turn;
      hold(false);
      now({ going: true });
      // Nothing is seen of it: the sheet is there first.
      void reallyRest(FADE_MS).then(() => mine === turn && goal !== undefined && hurry(true));
    }
    now({ held: false });
  },
  back(what: "part" | "journey"): void {
    if (!playing) return;
    const by = player.isEarly(what) ? 1 : 0;
    if (what === "part") player.goTo(Math.max(0, player.part() - by));
    else player.start(Math.max(0, playing.journey - by));
  },
  on(what: "part" | "journey"): void {
    if (!playing) return;
    if (what === "part") player.goTo(player.part() + 1);
    else if (playing.journey + 1 < JOURNEYS.length) player.start(playing.journey + 1);
  },
  /** Everything stands still, or goes on. */
  stand(is: boolean): void {
    if (!playing) return;
    if (!playing.going) hold(is);
    now({ held: is });
    stayLight();
  },
  /** Ends it, and leaves one where one is. */
  stop(): void {
    if (!playing) return;
    const left: Left = { journey: playing.journey, part: player.part() };
    end();
    sessionStorage.setItem(LEFT, JSON.stringify(left));
  },
  /** Goes on with what this page was opened for, if it was. */
  resume(with_: NonNullable<typeof hands>): boolean {
    hands = with_;
    const at = readAt();
    if (at?.opens) {
      keepAt({ opens: undefined });
      void play(at);
    } else if (at) {
      // The app's world is a new one: its part is come to again from the beginning.
      cut(at.journey);
      player.start(at.journey, partOf(cuts.parts, at.goal ?? at.moment));
    }
    return at !== null;
  },
  leave: () => unwind?.(),
};

const hurry = (is: boolean) => {
  rush(is);
  paced();
  void world({ kind: "hurry", is });
};
/** What was done on the way has got to the server, as it would have in the time that it takes. */
async function inStep(): Promise<void> {
  const isSent = () => document.querySelector('.stage[data-unsent="0"]');
  for (let i = 0; i < 40 && navigator.onLine && !isSent(); i++) await reallyRest(4);
}
const layCard = (journey: number, to: number | undefined) => {
  const { name, about } = JOURNEYS[journey] as Journey;
  if (to === undefined) return showCard(name, `${journey + 1} of ${JOURNEYS.length}\n${about}`);
  const part = partOf(cuts.parts, to);
  showCard((cuts.parts[part] as Part).name, `Part ${part + 1} of ${cuts.parts.length}\n${name}`);
};
/**
 * The phone does not go dark while it is only looked at. (Safari allows this to a page that has been
 * touched, and a journey opens some anew: the list says what to do.)
 */
const stayLight = () => void navigator.wakeLock?.request("screen").catch(() => undefined);

/** Opens a journey: a sheet with its name comes over the page, and the app is opened anew under it. */
async function begin(journey: number, theme: Theme, to?: number): Promise<void> {
  const next = JOURNEYS[journey] as Journey;
  turn++;
  goal = to ?? 0;
  cut(journey);
  hold(false);
  rush(false);
  now({ journey, moment: 0, held: false, going: true });
  const [since, missed, took] = [real.date(), [], []];
  const at: At = {
    journey,
    moment: 0,
    theme,
    missed,
    took,
    since,
    asked: since,
    goal: to,
    opens: true,
  };
  sessionStorage.setItem(JOURNEY, JSON.stringify(at));
  layCard(journey, to);
  await reallyRest(FADE_MS);
  // For a journey by night the sheet itself gets dark before what is under it is another page, and for
  // the one after it as it was.
  const seen = () => getComputedStyle(document.body).color;
  const was = seen();
  const wear = () => applyTheme(next.night ? "night" : theme);
  // (The app says its theme of the body too, which the sheet is a part of.)
  delete document.body.dataset.theme;
  wear();
  // (The app that is left may still be reading its own settings, and put those back.)
  addEventListener("pagehide", () => (wear(), freshLock()), { once: true });
  if (was !== seen() && to === undefined) await reallyRest(460 * quick());
  unwind?.();
  Object.assign(server, WELL);
  freshLock();
  sessionStorage.removeItem("fd-place-here");
  nextJournal(next.journal);
  nextWritten(next.written?.() ?? []);
  keepBar();
  location.assign(addressOf(next.at ?? { view: "write" }));
}

/** The app has read its journal and shows what it was opened at. */
async function begun(): Promise<void> {
  const isHere = () => document.querySelector("html:not([data-arriving]) .stage[data-sync]");
  for (let i = 0; i < 2500 && !isHere(); i++) await reallyRest(4);
}

/** Plays what this page was opened for. */
async function play({ journey, moment: from, goal: to, left, spent: before }: At): Promise<void> {
  const mine = ++turn;
  const isLast = () => mine === turn;
  const { name, moments, ready } = JOURNEYS[journey] as Journey;
  cut(journey);
  goal = to ?? (from === 0 ? 0 : undefined);
  stayLight();
  const back = wind();
  const unmind = minding();
  // Safari lets a page copy only when a finger has pressed. (And what the owner has copied stays.)
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: () => Promise.resolve() },
    configurable: true,
  });
  unwind = () => {
    unwind = undefined;
    unmind();
    Reflect.deleteProperty(navigator, "clipboard");
    noHand();
    back();
    setPace(1);
  };
  let at = from;
  let isLeaving = false;
  const missed = (what: string, why: unknown) =>
    keepAt({ missed: [...(readAt()?.missed ?? []), `${name}, "${what}": ${String(why)}`] });
  const does: Hands = {
    ...(hands as NonNullable<typeof hands>),
    isPassing: () => goal !== undefined && goal > at + 1,
    leaves: ({ journal: after = JOURNEYS[journey]?.journal, written } = {}) => {
      isLeaving = true;
      nextJournal(after ?? "years");
      if (written) nextWritten(written);
      keepAt({ moment: at + 1, spent: spent(), left: real.date(), opens: true });
      addEventListener("pagehide", keepBar, { once: true });
    },
  };
  /** The moment is over: how long it took is written down, unless it was hurried. */
  const over = (moment: number) => {
    if (goal !== undefined) return;
    const took = readAt()?.took ?? [];
    took[moment] = Math.round(spent());
    keepAt({ took });
  };
  // What the last page has said of itself goes on from there.
  if (goal === undefined && left)
    began = watched() - ((before ?? 0) + real.date() - left) * quick();
  flushSync(() =>
    now({ journey, moment: Math.max(0, from - 1), held: false, going: goal !== undefined }),
  );
  if (goal !== undefined) hurry(true);
  else paced();
  try {
    await begun();
    if (from === 0) await ready?.(does);
  } catch (error) {
    missed("its beginning", error);
  }
  if (!isLast()) return;
  await settled();
  if (from > 0) {
    // What was done by leaving the last page is looked at here.
    await rest((moments[from - 1] as Moment).hold ?? HOLD_MS);
    over(from - 1);
  }
  for (; at < moments.length; at++) {
    const moment = moments[at] as Moment;
    if (moment.touch && isWide()) continue;
    if (!isLast()) return;
    if (goal !== undefined && at >= goal) {
      await arrive(isLast, at);
      if (!isLast()) return;
    }
    if (goal === undefined) {
      began = watched();
      keepAt({ moment: at, left: undefined });
    }
    flushSync(() => now({ moment: at }));
    paced();
    await rest(readingTime(moment.says));
    if (!isLast()) return;
    try {
      await (goal === undefined || !moment.passed ? moment.does : moment.passed)?.(does);
    } catch (error) {
      if (!isLast()) return;
      missed(moment.says, error);
      isLeaving = false;
    }
    // The page goes, and the next one goes on from here.
    if (isLeaving) return;
    lift();
    await settled();
    if (goal !== undefined) await inStep();
    await rest(moment.hold ?? HOLD_MS);
    if (!isLast()) return;
    over(at);
  }
  const { theme, missed: not, took } = readAt() as At;
  // (What only a phone has took no time.)
  const each = moments.map((_, i) => took[i] ?? 0);
  sessionStorage.setItem(`${OVER}${journey}`, JSON.stringify({ missed: not, took: each }));
  if (journey + 1 < JOURNEYS.length) return begin(journey + 1, theme);
  end();
  dispatchEvent(new Event(ENDED));
}
/** The last journey has come to its end. */
export const ENDED = "fd-demo-ended";

/** It is where it was going: the sheet goes away, and it goes on from here as it is meant. */
async function arrive(isLast: () => boolean, moment: number): Promise<void> {
  await settled();
  hurry(false);
  const { since = 0, asked, goal: to } = readAt() ?? {};
  if (asked) {
    const all = JSON.parse(sessionStorage.getItem(JUMPS) ?? "[]") as unknown[];
    const { journey = 0 } = playing ?? {};
    sessionStorage.setItem(
      JUMPS,
      JSON.stringify([...all, { journey, to: moment, ms: real.date() - asked }]),
    );
  }
  const least = to === undefined ? JOURNEY_MS : PART_MS;
  await reallyRest(Math.max(0, least - (real.date() - since)));
  if (!isLast()) return;
  goal = undefined;
  keepAt({ goal: undefined, asked: undefined });
  hideCard();
  began = watched();
  now({ moment, going: false });
  if (playing?.held) hold(true);
  await rest(FADE_MS);
}

/** How everything around the app is when nothing is wrong. */
const WELL = {
  away: false,
  version: undefined,
  behind: 0,
  byItself: true,
  reset: false,
  isLost: false,
  wrong: undefined,
  slow: 140,
  troubles: [],
};
function end(): void {
  const was = readAt();
  turn++;
  goal = undefined;
  hold(false);
  rush(false);
  unwind?.();
  hideCard();
  sessionStorage.removeItem(JOURNEY);
  sessionStorage.removeItem(LEFT);
  // A field brings its keyboard up again (see DEMO_SCRIPT).
  (document.activeElement as HTMLElement | null)?.blur();
  for (const each of document.querySelectorAll("[inputmode=none]"))
    each.removeAttribute("inputmode");
  Object.assign(server, WELL, { troubles: [] });
  whereabouts.refuse = false;
  if (!navigator.onLine) signal(true);
  const theme = was?.theme ?? "system";
  applyTheme(theme);
  void journal().then((store) => store.setSettings({ theme }));
  flushSync(() => now(undefined));
}
