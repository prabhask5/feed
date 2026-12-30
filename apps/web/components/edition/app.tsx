"use client";

// Feed, the app (spec 23): one page, on which everything is a sheet of the stage. The blank page is
// in it as sent; the rest is fetched once that can be written on. The address says where one is,
// and is read here: the server is never told.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  fitHeadline,
  move,
  type Place as Spot,
  pulse,
  roll,
  shake,
  Stage,
  TIMES,
  typeset,
  unseen,
  wait,
} from "@feed/press";
import type { SyncStatus } from "@feed/local";
import { clock, moonName, weekday, where } from "@feed/shared/edition/words";
import type { CountedYear } from "@/lib/client/back";
import { demoMode, isDemo, toSignIn } from "@/lib/client/demo";
import { journal, kick, onReach, startSync } from "@/lib/client/journal";
import { isLocked, readLock, stampSeen, updateLock } from "@/lib/client/lock";
import { atRest } from "@/lib/client/rest";
import { applyTheme, type Theme } from "@/lib/client/theme";
import type * as Whereabouts from "@/lib/client/where";
import { addressOf, type Place, placeAt, samePlace } from "@/lib/edition/address";
import { arrivedFrom } from "@/lib/edition/arrive";
import { minds, putAway } from "@/lib/edition/keyboard";
import type { SlipOf } from "@/lib/edition/messages";
import type * as Reading from "@/lib/edition/read";
import { minutesHere, todayHere } from "@/lib/edition/today";
import type { DemoSlip } from "@/components/demo/demo-slip";
import type * as SheetsOf from "./sheets";
import { WriteSheet } from "./write";

type Sheets = typeof SheetsOf;
type Read = typeof Reading;
type Paper = Reading.Paper;

/** What is on the sheets. A sheet that has not been needed yet has nothing, and is not there. */
interface Shown {
  paper?: Paper;
  told?: Reading.Told;
  /** Where the story was opened from, in words. */
  back?: string;
  months?: Reading.Month[];
  reveal?: string;
  year?: { year: number } & Partial<CountedYear>;
  settings?: boolean;
  page?: Extract<Place, { view: "settings" }>["page"];
  first?: boolean;
  lost?: boolean;
  /** The sheet that could not be read. */
  broke?: string;
}

/** How something was asked for. */
interface By {
  /** What was pressed: what a sheet opens out of. */
  from?: Element | Spot;
  /** A finger has pushed the paper this far already. */
  hand?: number;
  direction?: 1 | -1;
  history?: "push" | "replace" | "none";
  /** It has moved already, by the browser's own hand. */
  still?: boolean;
  /** The story is thrown away on the way back. */
  tear?: boolean;
  /** Told when it is there. */
  arrived?: () => void;
  /** The last that was asked for while the browser was on its way back. */
  last?: Place;
}

/** A step back that has not been taken by now is not coming. */
const LOST_MS = 600;
const cameFrom = () => (history.state as { from?: Place } | null)?.from;

/** How long a draft waits for the next letter before it is kept. */
const DRAFT_MS = 250;
/** What was said about a printed thought stays this long before the quiet line is back. */
const SAID_MS = 1600;
/** A server that is back within this is not worth a word. */
const DOUBT_MS = 3000;
/** A first sync shorter than this shows nothing. */
const FIRST_MS = 300;

/** The same functions for as long as the page lives, each doing what the newest one does. */
function useHands<T extends Record<string, (...args: never[]) => unknown>>(hands: T): T {
  const latest = useRef(hands);
  latest.current = hands;
  const [stable] = useState(
    () =>
      Object.fromEntries(
        Object.keys(hands).map((name) => [
          name,
          (...args: never[]) => latest.current[name]?.(...args),
        ]),
      ) as T,
  );
  return stable;
}

/** The sheet a place is shown on. */
const sheetOf = (place: Place): string =>
  place.view === "settings" && place.page ? "page" : place.view;

export function App() {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage>(null);
  const words = useRef<HTMLTextAreaElement>(null);
  const count = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const rule = useRef<HTMLDivElement>(null);

  const [today, setToday] = useState<string>();
  const [sheets, setSheets] = useState<Sheets>();
  const [shown, setShown] = useState<Shown>({});
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set());
  const [locked, setLocked] = useState<"yes" | "opening" | "no">("no");
  const [slip, setSlip] = useState<SlipOf>();
  /** How many changes wait for a signal; nothing while there is one. */
  const [kept, setKept] = useState<number>();
  const [night, setNight] = useState(false);
  /** What the switch says: at once, and not when night has spread. */
  const [asksNight, setAsksNight] = useState(false);
  const [wide, setWide] = useState(false);
  const [across, setAcross] = useState(3);
  /** The slip of the demo, in the demo. */
  const [Demo, setDemo] = useState<typeof DemoSlip>();

  /** What an event has to know at once, and what the page does not show. */
  const now = useRef({
    today: "",
    /** Where one is going, or is. */
    place: { view: "write" } as Place,
    /** Counts what is asked for: an answer to an older question is not shown. */
    asked: 0,
    /** Thoughts written or changed on this page: their coming is no news. */
    mine: new Set<string>(),
    /** Sheets on their way into the paper: what they carry is not in it before they land. */
    flying: 0,
    away: false,
    unsent: new Set<string>(),
    /** Those that waited for a signal: that they have gone is said once, of all of them. */
    owed: undefined as Set<string> | undefined,
    /** How far down each paper was when it was left. */
    read: new Map<string, number>(),
    /** How many changes wait. */
    kept: 0,
    refused: 0,
    /** That there is no signal, or no answer, has been said: then so is that it is back. */
    told: undefined as "lost" | "server" | undefined,
    how: undefined as "lost" | "server" | undefined,
    doubt: undefined as ReturnType<typeof setTimeout> | undefined,
    /** Today's thoughts as they were last counted: one more from elsewhere is seen to come. */
    todays: undefined as Set<string> | undefined,
    said: undefined as ReturnType<typeof setTimeout> | undefined,
    drafting: undefined as ReturnType<typeof setTimeout> | undefined,
    /** How the step back that the browser was asked for is to look. */
    by: undefined as By | undefined,
    started: false,
    whereabouts: undefined as typeof Whereabouts | undefined,
    place_name: undefined as string | undefined,
    slips: [] as SlipOf[],
    unpackingSince: undefined as number | undefined,
    unpackingShown: false,
    /** The press of the first time is on its way up: it is in the page, and not on show yet. */
    pressing: false,
  });
  const latest = useRef({ shown, today, sheets });
  latest.current = { shown, today, sheets };

  const show = (change: Partial<Shown>) =>
    flushSync(() => setShown((was) => ({ ...was, ...change })));
  const on = () => stage.current as Stage;

  // ── Slips ────────────────────────────────────────────────────────────────

  /** Says something, or keeps it until what is being said has been answered. */
  const give = (make: SlipOf | ((words: Sheets["MESSAGES"]) => SlipOf)) =>
    void rest().then(([{ MESSAGES, queued }]) => {
      const it = now.current;
      it.slips = queued(it.slips, typeof make === "function" ? make(MESSAGES) : make);
      setSlip(it.slips[0]);
    });
  const take = (what: string | SlipOf) =>
    void rest().then(() => {
      const it = now.current;
      it.slips = it.slips.filter((each) => each.about !== what && each !== what);
      setSlip(it.slips[0]);
    });

  // ── The quiet line ───────────────────────────────────────────────────────

  const quiet = () =>
    [
      clock(minutesHere()),
      now.current.place_name && where(now.current.place_name),
      moonName(now.current.today).toLowerCase(),
    ]
      .filter(Boolean)
      .join(", ");
  /** How many thoughts today has. The key it is on makes room for every figure after the first. */
  const counted = (thoughts: number) => {
    const wheel = count.current;
    if (!wheel) return;
    const text = String(thoughts);
    const key = wheel.closest("button") as HTMLElement;
    key.dataset.counted = "";
    key.style.transform = text.length > 1 ? `translateX(${1 - text.length}ch)` : "";
    if (wheel.textContent) return void roll(wheel, text);
    // The first time, it is there and not on its way.
    key.style.transition = "none";
    wheel.textContent = text;
    void key.offsetWidth;
    key.style.transition = "";
  };
  const say = (text: string, stays?: number) => {
    clearTimeout(now.current.said);
    now.current.said = undefined;
    if (line.current) void typeset(line.current, text);
    if (stays !== undefined)
      now.current.said = setTimeout(() => {
        now.current.said = undefined;
        say(quiet());
      }, stays);
  };
  /** The minute has changed, or the place: the line is right again, without a movement. */
  const tick = () => {
    const day = todayHere();
    if (day !== now.current.today) {
      now.current.today = day;
      flushSync(() => setToday(day));
      again();
      // Today's paper is another one from now on, and so is the colour behind the page.
      const { started, place } = now.current;
      if (started && locked === "no")
        if (sees(place) === "today") void go(place, { history: "none", still: true });
        else tint(on().current);
    }
    if (!now.current.said && line.current) line.current.textContent = quiet();
  };

  // ── Reading ──────────────────────────────────────────────────────────────

  const loading = useRef<Promise<[Sheets, Read]>>(undefined);
  /** Everything but the blank page, and what reads for it. */
  const rest = () =>
    (loading.current ??= Promise.all([
      import("./sheets"),
      import("@/lib/edition/read"),
      faces(),
    ]).then(([parts, read]): [Sheets, Read] => {
      if (!latest.current.sheets) {
        flushSync(() => setSheets(parts));
        parts.pressedOnce(root.current as HTMLElement);
      }
      return [parts, read];
    }));

  /** Reads what a place shows. Gives what puts it on its sheet. */
  const prepare = async (to: Place): Promise<() => void> => {
    const [, read] = await rest();
    const isAway = () => now.current.away;
    if (to.view === "write" || to.view === "paper") {
      const day = (to.view === "paper" && to.day) || now.current.today;
      const paper = await read.brought(
        isAway,
        () => read.readPaper(day, now.current.today),
        (found) => found.entries.length > 0,
      );
      return () => show({ paper });
    }
    if (to.view === "story") {
      const told = await read.brought(isAway, () => read.readStory(to.id), Boolean);
      return () => show({ told });
    }
    if (to.view === "papers") {
      const months = await read.readMonths();
      return () => show({ months });
    }
    if (to.view === "back") {
      const { countYear } = await import("@/lib/client/back");
      const year = to.year ?? Number(now.current.today.slice(0, 4));
      // A year is counted once it is all here: half of one is another crossword.
      const counted = await read.brought(
        isAway,
        () => countYear(year, now.current.today),
        () => false,
      );
      return () => show({ year: { year, ...counted } });
    }
    if (to.view === "lost") return () => show({ lost: true });
    return () => show(to.page ? { page: to.page, settings: true } : { settings: true });
  };
  /** The shape of a place whose words are still being read. */
  const guess = (to: Place) => {
    if (to.view === "write" || to.view === "paper") show({ paper: undefined });
    else if (to.view === "papers" && !latest.current.shown.months)
      show({
        months: latest.current.sheets?.guessMonths(now.current.today),
        reveal: now.current.today,
      });
    else if (to.view === "back")
      show({ year: { year: to.year ?? Number(now.current.today.slice(0, 4)) } });
  };

  // ── Getting about ────────────────────────────────────────────────────────

  /** Colours what is around the page like the sheet on it. */
  const tint = (name: string) => {
    const sheet = on().view(name);
    const paper = [...sheet.classList].find((each) => /^paper-\d$/.test(each));
    if (paper)
      for (const at of [document.body, on().root])
        at.className = at.className.replace(/paper-\d/, paper);
    const colour = getComputedStyle(on().wide ? on().root : sheet).backgroundColor;
    for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
      meta.setAttribute("content", colour);
  };
  /** Whoever reads the page aloud, or moves in it with keys, is on the sheet that is on show. */
  const attend = (name: string) => {
    if (name === "write") return;
    const sheet = on().view(name);
    if (!sheet.contains(document.activeElement) && document.activeElement !== words.current)
      (sheet.querySelector<HTMLElement>("[data-scroll]") ?? sheet).focus({ preventScroll: true });
    sheet.dispatchEvent(new Event("came"));
  };

  /** What a place comes to: on a wide stage the blank page and today's paper are one. */
  const sees = (place: Place): string =>
    (place.view === "write" && on().wide) || (place.view === "paper" && !place.day)
      ? "today"
      : addressOf(place);

  /** The paper of a day: today's has none in its address. */
  const paperOf = (day?: string): Place => ({
    view: "paper",
    ...(day && day !== now.current.today ? { day } : {}),
  });
  const go = async (asked: Place, by: By = {}): Promise<void> => {
    const it = now.current;
    // The browser goes back a moment after it is asked to. What is pressed in that moment comes
    // after it: a second step back would leave Feed. (Only the last of it: nobody waits for more.)
    const step = it.by;
    if (step && by.history !== "none") {
      step.last = asked;
      await new Promise((gone) => {
        addEventListener("popstate", gone, { once: true });
        setTimeout(gone, LOST_MS);
      });
      if (step.last !== asked) return;
    }
    const from = it.place;
    // Beside the paper the blank page is always there: going to it is putting the cursor on it.
    // (Unless the browser goes back to where the paper was beside it.)
    if (
      asked.view === "write" &&
      by.history !== "none" &&
      on().wide &&
      it.started &&
      sheetOf(from) !== "write"
    ) {
      words.current?.focus({ preventScroll: true });
      if (["paper", "papers", "back"].includes(on().current)) return;
    }
    // To where one is already: nothing moves, and there is nothing new to go back from.
    // (The press of the first time is no place: it is left for the one it stands before.)
    const isFirst = it.pressing || on().current === "first";
    if (!by.history && it.started && !isFirst && sees(asked) === sees(from)) return;
    if (by.history !== "none") {
      const back = cameFrom();
      if (!by.history && back && samePlace(back, asked)) {
        // The way there is the way back. The browser says when it has gone there.
        return new Promise((arrived) => {
          it.by = { ...by, arrived };
          history.back();
        });
      }
      const replaces = by.history === "replace";
      history[replaces ? "replaceState" : "pushState"](
        { from: replaces ? back : from },
        "",
        addressOf(asked),
      );
    }
    // (Only here: what comes to nothing, as a second press of the same key, stops nothing.)
    const mine = ++it.asked;
    it.place = asked;
    if (asked.view === "write" && !on().wide) {
      await on().next(async () => {
        if (by.still) on().show("write");
        else if (on().current !== "write") await on().freshSheet("write");
      });
      printedIn();
      tint("write");
      return;
    }
    if (asked.view !== "write") putAway();
    const name = asked.view === "write" ? "paper" : sheetOf(asked);
    // What is gone to begins at its beginning. What is gone back to is as it was left: by the
    // browser, or as the story or the page that lay on it closes. (The papers are where the day is.)
    const isBack = by.history === "none" && !by.arrived;
    const isLeft = isBack || (/story|page/.test(on().current) && name !== "story");
    const day = (asked.view === "paper" && asked.day) || it.today;
    const wasDay = latest.current.shown.paper?.day;
    // (All the papers are one sheet: how far each was read is noted as it is left.)
    if (wasDay && on().current === "paper") it.read.set(wasDay, on().scroller("paper").scrollTop);
    const isOther = name === "paper" && day !== wasDay;
    const begins = () => {
      if (isOther || (on().current !== name && name !== "papers" && (name === "story" || !isLeft)))
        on().beginAt(name, (isBack && isOther && it.read.get(day)) || 0);
    };
    if (asked.view === "story") show({ back: backWords(from) });
    // A correction that was begun is left as it was: the sheet closes with its words on it.
    // (One that is thrown away is torn up as it is.)
    const left = () => on().view("story").dispatchEvent(new Event("left"));
    if (on().current === "story" && !by.tear) left();

    // What cannot be read is a page that broke: it says so, and the rest goes on.
    const ready = prepare(asked).then(
      (apply) => () => (latest.current.shown.broke && show({ broke: undefined }), apply()),
      (error: unknown) => (console.error(error), () => show({ broke: name })),
    );
    // A paper, the papers and the back page have a shape to wait in; what else there is comes with
    // its words.
    // (What is thrown away is torn up over them, and that is worth the wait.)
    const soon = await (["paper", "papers", "back"].includes(name) && !by.tear
      ? Promise.race([ready, unseen()])
      : ready);
    if (mine !== it.asked) return;
    if (
      asked.view === "story" &&
      soon &&
      !latestTold(asked.id, soon) &&
      !latest.current.shown.broke
    ) {
      // Thrown away since, or never here: the paper is what there is.
      return go({ view: "paper" }, { history: "replace", still: true });
    }
    if (!soon) {
      await rest();
      guess(asked);
      unsolved(name);
      if (name === "papers") measure();
      await on().next(() => {
        begins();
        return on().read(
          name,
          ready.then((apply) => {
            if (mine === it.asked) apply();
          }),
          true,
        );
      });
    } else
      await on().next(async () => {
        if (mine !== it.asked) return;
        begins();
        await travel(name, asked, by, () => {
          soon();
          unsolved(name);
        });
      });
    if (by.tear) left();
    if (name === "back") void latest.current.sheets?.solveAll(on().view("back"));
    if (mine !== it.asked) return;
    printedIn();
    tint(name);
    attend(name);
    // What changed on the way here was not looked for.
    again();
  };
  /** The clues of the back page are solved in front of whoever comes to them, each time. */
  const unsolved = (name: string) => {
    if (name === "back") on().view("back").dataset.unsolved = "";
  };
  /** The press of the first time is left behind: it does not go on turning where nobody sees it. */
  const printedIn = () =>
    !now.current.pressing &&
    setShown((was) => (was.first && on().current !== "first" ? { ...was, first: false } : was));
  /** Whether a story was found. It is put on its sheet by asking. */
  const latestTold = (id: string, apply: () => void): boolean => {
    apply();
    return latest.current.shown.told?.row.id === id && !latest.current.shown.told.row.deleted_at;
  };
  const backWords = (from: Place): string =>
    from.view === "papers"
      ? "Papers"
      : from.view === "write" && !on().wide
        ? "Write"
        : from.view === "paper" && from.day && from.day !== now.current.today
          ? "The paper"
          : "Today";

  const icon = () => on().view("write").querySelector("[data-paper-icon]") as Element;
  const tileOf = (day: string) => latest.current.sheets?.tileOf(on().view("papers"), day);
  const spotOf = (from: Element | Spot): Spot =>
    from instanceof Element ? on().place(from) : from;
  const story = (name: string, id: string) =>
    on()
      .view(name)
      .querySelector(`[data-story="${CSS.escape(id)}"]`);

  /** The movement from the sheet on show to another. `apply` puts on it what it shows. */
  const travel = async (
    name: string,
    to: Place,
    { from, hand, direction, still, tear }: By,
    apply: () => void,
  ): Promise<void> => {
    const press = on();
    const was = press.current;
    const wasDay = latest.current.shown.paper?.day;
    if (was === name) {
      if (still || !press.root.isConnected) return (apply(), press.show(name));
      if (name === "paper") {
        const day = (to.view === "paper" && to.day) || now.current.today;
        if (day === wasDay) return apply();
        if (from instanceof Element) return press.bringUp(apply, from);
        // What a finger brings comes from the finger's side, and everything else from the left.
        return press.cover(name, apply, hand ? direction : -1, hand);
      }
      if (name === "back" && to.view === "back") {
        return press.cover(name, apply);
      }
      if (to.view === "settings" && to.page && to.page !== latest.current.shown.page)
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
    if (was === "lock" && from) return press.unfold(name, spotOf(from));
    if (name === "story") {
      if (from instanceof Element) return press.openStory("story", from);
      return press.cover("story");
    }
    if (was === "story") {
      const id = latest.current.shown.told?.row.id ?? "";
      if (name === "paper" || name === "papers")
        return press.closeStory(name, () => story(name, id));
    }
    if (name === "paper") {
      if (was === "write") return press.unfold("paper", press.place(icon()));
      if (was === "papers") {
        const day = latest.current.shown.paper?.day ?? "";
        const tile = from instanceof Element && from.matches("[data-day]") ? from : tileOf(day);
        if (!tile) return press.cover("paper");
        return press.unfold("paper", press.place(tile));
      }
      if (was === "back") return press.turnTo("paper", -1);
      if (from) return press.unfold("paper", spotOf(from));
      return press.cover("paper");
    }
    if (name === "papers" && was === "paper") {
      const day = latest.current.shown.paper?.day ?? "";
      show({ reveal: day });
      const lies = press.view("papers").querySelector(`[data-day="${day}"]`);
      if (!lies) return press.cover("papers");
      return press.foldOnto("papers", () => press.place(tileOf(day) ?? lies));
    }
    if (name === "back" && was === "paper") return press.turnTo("back", 1);
    return press.cover(name);
  };

  /** How many papers lie side by side. */
  const measure = () => {
    const sheet = root.current?.querySelector<HTMLElement>(':scope > [data-view="papers"]');
    const many = sheet && latest.current.sheets?.howManyAcross(sheet, on().wide);
    if (many) flushSync(() => setAcross(many));
  };

  // ── What changes while it is looked at ───────────────────────────────────

  /** Reads again what is on show, after something changed on this device or came from another. */
  const refresh = async (): Promise<void> => {
    const it = now.current;
    if (!it.started) return;
    const store = await journal();
    const status = await store.status();
    await adopt(true);
    // For whoever has to know when the device and the server are in step: the tests.
    root.current?.setAttribute("data-sync", status.unpacking ? "first" : "done");
    root.current?.setAttribute("data-unsent", it.flying > 0 ? "" : String(status.unsent));
    await news(status);
    if (status.unpacking && !it.away) void firstTime();
    if (it.flying > 0) return;
    const todays = await store.idsOf(it.today);
    counted(todays.length);
    // On the blank page it is seen there that one has come.
    const isNew = it.todays && todays.some((id) => !it.todays?.has(id) && !it.mine.has(id));
    it.todays = new Set(todays);
    if (!latest.current.sheets) return;
    const [{ glow }, read] = await rest();
    if (isNew && !status.unpacking && on().current === "write")
      void glow(count.current?.closest("button"));
    const { shown: seen } = latest.current;
    const current = on().current;
    if (seen.paper && (current === "paper" || current === "story")) {
      const paper = await read.readPaper(seen.paper.day, it.today);
      if (latest.current.shown.paper?.day !== paper.day || it.flying > 0) return;
      const { isEmpty, come, gone, other } = read.changes(seen.paper, paper, it.mine);
      // Nothing on the page moves under whoever is reading it: they are told, and choose.
      if (current === "paper" && !isEmpty && come.length + gone > 0 && !status.unpacking)
        give(({ more }) =>
          more(come.length, () => void bring(true, true).then(() => come.map(lit))),
        );
      // Their own, printed faster than it could be laid out, make room for themselves; and so does
      // one that reads otherwise now.
      else {
        await bring(
          seen.paper.entries.length !== paper.entries.length || other.length > 0,
          false,
          paper,
        );
        if (!status.unpacking) for (const id of other) if (!it.mine.has(id)) lit(id);
      }
    }
    if (current === "back" && seen.year) {
      const { countYear } = await import("@/lib/client/back");
      const { year } = seen.year;
      const counted = await countYear(year, it.today);
      if (latest.current.shown.year?.year === year) show({ year: { year, ...counted } });
    }
    if (current === "papers") {
      const months = await read.readMonths();
      const had = latest.current.shown.months;
      if (JSON.stringify(months) !== JSON.stringify(had)) show({ months });
      if (isNew && had && !status.unpacking) void glow(tileOf(it.today));
    }
    if (current === "story" && seen.told) {
      const told = await read.readStory(seen.told.row.id);
      if (told && latest.current.shown.told?.row.id === told.row.id) {
        const was = latest.current.shown.told.row;
        show({ told });
        if (told.row.deleted_at && !was.deleted_at) (await deed()).thrownAway(was.id);
        if (was.body !== told.row.body && !it.mine.has(told.row.id))
          void glow(on().view("story").querySelector("h2[data-headline]"));
      }
    }
  };
  /** A story that has come, or changed, from somewhere else. */
  const lit = (id: string) =>
    void latest.current.sheets?.glow(on().view("paper").querySelector(`[data-story="${id}"]`));
  /** Many changes at once, as in a first sync, are read as one. */
  const reading = useRef<{ busy: boolean; again: boolean }>({ busy: false, again: false });
  const again = () => {
    const state = reading.current;
    if (state.busy) return void (state.again = true);
    state.busy = true;
    void fresh
      .current()
      // (What cannot be read again stays as it is on the page.)
      .catch(console.error)
      .finally(() => {
        state.busy = false;
        if (state.again) {
          state.again = false;
          again();
        }
      });
  };
  const fresh = useRef(refresh);
  fresh.current = refresh;
  /** Lays the paper on show out again. The stories that were there make room for those that were not. */
  const bring = async (
    moved: boolean,
    asked = false,
    /** What was found when it was decided to lay it out: read again, there might be more in it. */
    found?: Reading.Paper,
  ) => {
    const day = latest.current.shown.paper?.day;
    if (!day) return;
    const [, read] = await rest();
    const paper = found ?? (await read.readPaper(day, now.current.today));
    if (latest.current.shown.paper?.day !== day) return;
    // The slip that was pressed goes by itself.
    if (!asked) take("more");
    const change = () => show({ paper });
    if (moved && on().current === "paper") await on().next(() => on().shuffle("paper", change));
    else change();
  };

  /** What the sending of thoughts has to say: ink along the rule for each that went, and slips. */
  const news = async (status: SyncStatus) => {
    const it = now.current;
    const store = await journal();
    const entries = status.unsent > 0 ? await store.outbox(300) : [];
    const created = new Set(
      entries.flatMap((entry) => (entry.op.kind === "thought.create" ? [entry.target] : [])),
    );
    const waiting = new Set(entries.map((entry) => entry.target));
    const about = new Set(
      entries.flatMap((entry) => (entry.op.kind.startsWith("thought.") ? [entry.target] : [])),
    );
    const sent = [...it.unsent].filter((id) => !created.has(id)).length;
    it.unsent = created;
    // Some may have been waiting since Feed was last open.
    if (it.away || !it.owed) it.owed = new Set([...(it.owed ?? []), ...waiting]);
    setWaiting((was) => (was.size + about.size === 0 ? was : about));
    if (status.refused <= it.refused) {
      const wire = root.current?.querySelector("[data-view]:not([hidden]) [data-rule]");
      if (sent > 0 && wire && document.visibilityState === "visible")
        void pulse(wire, Math.min(sent, 5));
      if (!it.away && it.kept > 0 && ![...it.owed].some((id) => waiting.has(id))) isBack();
    }
    const kept = (it.kept = waiting.size);
    setKept(it.told ? kept : undefined);
    if (status.signedOut)
      give(({ signedOut }) => signedOut(kept, () => toSignIn(location.pathname)));
    else take("signed out");
    const { both } = status;
    if (both) {
      const seen = () => void store.seenBoth();
      // (Its own page says so itself.)
      if (on().current === "story" && latest.current.shown.told?.row.id === both) seen();
      else
        give((words) =>
          words.both(() => {
            seen();
            void go({ view: "story", id: both });
          }, seen),
        );
    }
    if (status.refused > it.refused) {
      it.owed.clear();
      const [letter] = (await store.deadLetters()).slice(-1);
      if (letter)
        give(({ refused }) => refused(() => void go({ view: "story", id: letter.target })));
    } else if (status.refused === 0) take("refused");
    it.refused = status.refused;
  };

  /** What waited has gone: how many there were is said, of all of them. */
  const isBack = () => {
    const it = now.current;
    const sent = it.owed?.size ?? 0;
    it.owed?.clear();
    if (!it.told && sent === 0) return;
    it.told = undefined;
    setKept(undefined);
    give(({ back }) => back(sent));
  };
  const signal = (how?: "lost" | "server") => {
    const it = now.current;
    if (it.how === how) return;
    it.how = how;
    it.away = how !== undefined;
    root.current?.toggleAttribute("data-away", it.away);
    clearTimeout(it.doubt);
    // What waited is about to go, and it is said when it has.
    if (!how) return void (it.kept === 0 && isBack());
    const tell = () => {
      it.told = how;
      setKept(it.kept);
      give(({ lost, server }) => (how === "lost" ? lost() : server(() => kick("online"))));
      again();
    };
    if (how === "lost") tell();
    else it.doubt = setTimeout(tell, DOUBT_MS);
  };

  // ── Writing ──────────────────────────────────────────────────────────────

  const keepDraft = async () => {
    clearTimeout(now.current.drafting);
    const area = words.current;
    if (area) await (await journal()).saveDraft(area.value);
  };
  const onWords = () => {
    if (words.current) fitHeadline(words.current);
    clearTimeout(now.current.drafting);
    now.current.drafting = setTimeout(() => void keepDraft(), DRAFT_MS);
  };
  /** Puts words on the blank page, before those that are there. */
  const putBack = (text: string) => {
    const area = words.current;
    if (!area) return;
    area.value = area.value ? `${text}\n${area.value}` : text;
    fitHeadline(area);
  };

  const print = () => {
    const it = now.current;
    const area = words.current as HTMLTextAreaElement;
    const written = area.value;
    const body = written.trim();
    if (!body) {
      area.focus({ preventScroll: true });
      return void shake(area.parentElement as Element);
    }
    clearTimeout(it.drafting);
    const press = on();
    const beside =
      press.wide && press.current === "paper" && latest.current.shown.paper?.day === it.today;
    const lead = beside && press.view("paper").querySelector(".lead, .nothing svg");
    it.flying++;
    void move(
      press.view("write").querySelector("[data-print]") as Element,
      [{ transform: "none" }, { transform: "scale(.96)" }, { transform: "none" }],
      200,
    );
    root.current?.setAttribute("data-unsent", "");
    let saved: Promise<string | undefined> = Promise.resolve(undefined);
    void press
      .next(() =>
        press.printThought("write", area, lead || icon(), icon(), () => {
          // (What was typed since it was pressed is of the next one.)
          area.value = area.value.slice(written.length);
          area.style.fontSize = "";
          // The keyboard stays up: the next page is already there.
          area.focus({ preventScroll: true });
          say(it.away ? "Printed, and kept here." : "Printed. Page one.", SAID_MS);
          saved = save(body);
        }),
      )
      .then(async () => {
        const id = await saved;
        it.flying--;
        if (!id) return;
        if (it.flying === 0) {
          const store = await journal();
          counted((await store.idsOf(it.today)).length);
          if (beside) await bring(true);
          again();
        }
      });
  };

  /** Keeps a thought. It is on the device for good when this resolves. */
  const save = async (body: string): Promise<string | undefined> => {
    const it = now.current;
    try {
      const store = await journal();
      const place = it.whereabouts?.whereNow();
      const row = await store.createThought(
        { body, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, where: place },
        { fromDraft: true },
      );
      it.mine.add(row.id);
      // No fix yet: one that comes within thirty seconds completes it.
      if (!place && it.whereabouts?.allowedHere()) it.whereabouts.stampedWithout(row.id);
      kick();
      // From the first thought on, the device is asked to keep them for good (spec 16).
      void navigator.storage?.persist?.();
      return row.id;
    } catch {
      putBack(body);
      const full = "No room left. It is still on the page.";
      // (On a phone the line is under the sign of no signal.)
      if (it.away) give(({ said }) => said(full));
      else say(full, 8000);
      return undefined;
    }
  };

  // ── A story ──────────────────────────────────────────────────────────────

  /** What is done with the story on show comes with its sheet: see `deeds`. */
  const tools = {
    on,
    now: now.current,
    told: () => latest.current.shown.told,
    from: cameFrom,
    paperOf,
    give,
    take,
    go,
    prepare,
    bring,
    again,
  };
  const deed = async () => (await rest())[0].deeds(tools);

  const hands = useHands({
    write: () => {
      // A phone brings its keyboard up only for a field that is given the cursor by the press
      // itself: the sheet is there, below the foot of the page, before it comes up.
      if (!on().wide) on().raise("write");
      words.current?.focus({ preventScroll: true });
      void go({ view: "write" });
    },
    paper: () => void go({ view: "paper" }),
    papers: () => void go({ view: "papers" }),
    back: () => void go({ view: "back" }),
    settings: () => void go({ view: "settings" }),
    front: () => void go({ view: "write" }, { history: "replace" }),
    again: () => go(now.current.place, { history: "none", still: true }),
    page: (page: NonNullable<Shown["page"]>) => void go({ view: "settings", page }),
    leavePage: () =>
      void go({
        view: "settings",
        ...(latest.current.shown.page === "new-passcode" ? { page: "passcode" } : {}),
      }),
    say: (text: string) => give(({ said }) => said(text)),
    day: (day: string, from?: Element) => void go(paperOf(day), { from }),
    story: (id: string, from: Element) => void go({ view: "story", id }, { from }),
    leaveStory: () => {
      const from = cameFrom();
      const day = latest.current.shown.told?.row.local_date;
      void go(from ?? paperOf(day), from ? {} : { history: "replace" });
    },
    year: () => {
      const year = latest.current.shown.year;
      const newest = Number(now.current.today.slice(0, 4));
      const to: Place =
        year?.before != null ? { view: "back", year: year.before } : { view: "back" };
      if (year?.before != null || year?.year !== newest) void go(to, { history: "replace" });
    },
    night: (dark: boolean) => void turnNight(dark),
    correct: async (...how: Parameters<ReturnType<Sheets["deeds"]>["correct"]>) =>
      (await deed()).correct(...how),
    lead: async () => (await deed()).lead(),
    throwAway: async () => (await deed()).throwAway(),
    versions: async () =>
      (await import("@/lib/client/revisions")).lookUp(() => latest.current.shown.told, show),
    opened: (from: Element) => void open(from),
    cameIn: (from: Element) => {
      // (Also while its page is still coming in: that has its end first.)
      if (on().current === "first" || now.current.pressing) void go({ view: "paper" }, { from });
      else setShown((was) => ({ ...was, first: false }));
    },
  });

  // ── Night ────────────────────────────────────────────────────────────────

  const dark = () => matchMedia("(prefers-color-scheme: dark)").matches;
  /** The theme that was asked for last. */
  const worn = useRef<"day" | "night">(undefined);
  /** Shows a theme. It spreads over the page from the moon, unless nothing is there to see it. */
  const wear = async (night: boolean, seen: boolean) => {
    const at = root.current;
    if (!at) return;
    const theme = night ? "night" : "day";
    // (Asked for twice, by the switch and by what it wrote down: the second would end the first.)
    if ((worn.current ?? at.dataset.theme) === theme) return;
    worn.current = theme;
    // (While one spreads the other can be asked for: iOS has both in a moment, for its app switcher.)
    const change = () => {
      // (The body has it too: what is under the stage, and behind the clock, is of one colour with it.)
      at.dataset.theme = document.body.dataset.theme = worn.current;
      flushSync(() => setNight(worn.current === "night"));
      tint(on().current);
    };
    flushSync(() => setAsksNight(night));
    if (seen && document.visibilityState === "visible")
      await on().next(async () => {
        if (worn.current === theme && at.dataset.theme !== theme) await on().spread(theme, change);
      });
    else change();
  };
  const turnNight = async (night: boolean) => {
    flushSync(() => setAsksNight(night));
    // The phone's own choice is not written down: it is followed again.
    const theme: Theme = night === dark() ? "system" : night ? "night" : "day";
    applyTheme(theme);
    turning.current = theme;
    await (await journal()).setSettings({ theme });
    turning.current = undefined;
    kick();
    await wear(night, true);
  };
  const themed = useRef<Theme>("system");
  /** What was chosen here and is not written down yet: whoever reads what is, reads the old one. */
  const turning = useRef<Theme>(undefined);
  /** The theme and the lock are the journal's: what was chosen elsewhere is this device's too. */
  const adopt = async (seen: boolean) => {
    // (Before the first word of the server a device goes by what it has on.)
    const theme = document.documentElement.dataset.theme as Theme | undefined;
    const settings = await (await journal()).settings(theme && { theme });
    const chosen = turning.current ?? settings.theme;
    themed.current = chosen;
    applyTheme(chosen);
    if (readLock()?.after !== settings.lock_after_s) updateLock({ after: settings.lock_after_s });
    await wear(chosen === "system" ? dark() : chosen === "night", seen);
  };

  // ── The lock ─────────────────────────────────────────────────────────────

  /** Puts the lock on. What was behind it is taken out of the page. */
  const lock = async () => {
    const html = document.documentElement;
    html.dataset.lock = "locked";
    // The page that the address is of arrives later; the lock is here now.
    delete html.dataset.arriving;
    const it = now.current;
    it.asked++;
    if (it.started) await keepDraft();
    if (words.current) {
      words.current.value = "";
      words.current.blur();
    }
    flushSync(() => {
      setLocked("yes");
      setShown({});
      setSlip(undefined);
    });
    it.slips = [];
    await rest();
    await new Promise((done) => requestAnimationFrame(done));
    if (html.dataset.lock !== "locked") return;
    on().show("lock");
    tint("lock");
    html.dataset.lock = "asking";
  };
  /** The passcode was right: the page opens out of the squares. */
  const open = async (from: Element) => {
    const press = on();
    stampSeen();
    const spot = press.place(from);
    flushSync(() => setLocked("opening"));
    delete document.documentElement.dataset.lock;
    await begin(spot);
    setLocked("no");
    void start.passcode();
  };

  // ── Beginning ────────────────────────────────────────────────────────────

  /** Reads the journal and shows where the address says one is. `out`: what the page opens from. */
  const begin = async (out?: Spot | "fresh") => {
    const it = now.current;
    const store = await journal();
    // A draft, and words handed over in the address (`/new?text=…`, spec 13).
    const handed = new URLSearchParams(location.search).get("text")?.trim();
    const draft = await store.draft();
    if (draft && words.current && !words.current.value) putBack(draft);
    if (handed) putBack(handed);
    if (handed || /^(\/demo)?\/new$/.test(location.pathname)) {
      history.replaceState(history.state, "", addressOf({ view: "write" }));
      void keepDraft();
    }
    if (!it.started) {
      it.started = true;
      store.onChange(again);
      store.onPlaces(again);
    }
    await adopt(false);
    counted((await store.idsOf(it.today)).length);
    const place = placeAt(location.pathname);
    it.place = place;
    // A page that opens out of something is seen doing it; another is seen once it is there. The
    // cursor is on the blank page either way: a field that cannot be seen is not given it.
    const arrives = () => {
      delete document.documentElement.dataset.arriving;
      if (place.view === "write" && !document.querySelector("[data-lock]"))
        words.current?.focus({ preventScroll: true });
    };
    if (place.view === "write" && !on().wide) {
      // (And not before: it would be there for a moment, gone, and then come.)
      // (It opens on paper, as the page before it ended. The lock is behind it, on the desk.)
      on().root.toggleAttribute("data-opens", !!out && on().current !== "lock");
      if (out)
        await on().next(() => {
          // The cursor comes when the sheet has: a phone goes to wherever the field is.
          delete document.documentElement.dataset.arriving;
          return out === "fresh"
            ? move(
                on().view("write"),
                [{ transform: "translateY(102%)" }, { transform: "none" }],
                TIMES.freshSheet,
              )
            : on().unfold("write", out);
        });
      else {
        arrives();
        on().show("write");
      }
      tint("write");
    } else {
      if (out || place.view === "write") arrives();
      await go(place, {
        history: "none",
        ...(out && out !== "fresh" ? { from: out } : { still: true }),
      });
    }
    delete on().root.dataset.opens;
    arrives();
    say(quiet());
    again();
    // Today's paper is read before it is asked for: it is there the moment it is.
    if (place.view === "write")
      void prepare(place).then((apply) => !latest.current.shown.paper && apply());
  };

  /**
   * The first time on a device the papers have to be brought: a wait worth watching. Whoever is
   * writing is not interrupted, and a short wait is not shown.
   */
  const firstTime = async () => {
    const it = now.current;
    it.unpackingSince ??= performance.now();
    if (it.unpackingShown || performance.now() - it.unpackingSince < FIRST_MS) return;
    if (words.current?.value || !["write", "paper"].includes(on().current)) return;
    it.unpackingShown = true;
    await rest();
    it.pressing = true;
    show({ first: true });
    await on().next(async () => {
      // (What was moving had its end first, and they may all be here by now.)
      if ((await (await journal()).status()).unpacking) await on().freshSheet("first");
    });
    it.pressing = false;
    printedIn();
    tint(on().current);
  };

  const start = useHands({
    begin,
    go,
    tick,
    lock: () => void lock(),
    signal,
    give,
    dark: (seen: boolean) => themed.current === "system" && void wear(dark(), seen),
    pop: (event: PopStateEvent) => {
      const by = now.current.by;
      now.current.by = undefined;
      // (Under the lock there is nothing to go to: the page that opens reads the address.)
      if (document.documentElement.dataset.lock) return;
      void go(placeAt(location.pathname), {
        ...by,
        history: "none",
        still: (event as { hasUAVisualTransition?: boolean }).hasUAVisualTransition === true,
      }).finally(by?.arrived);
    },
    whereabouts: async () => {
      const found = await import("@/lib/client/where");
      now.current.whereabouts = found;
      await found.follow((name) => {
        now.current.place_name = name;
        tick();
      });
    },
    passcode: async () => {
      const known = readLock();
      if (known && !known.stale && navigator.onLine)
        await (await import("@/lib/client/passcode-now")).askPasscode(known);
    },
    keepDraft: () => void keepDraft(),
    sized: () => {
      const press = on();
      const isWide = press.wide;
      if (isWide !== wide) {
        setWide(isWide);
        // The blank page has a place of its own now, or has to give the one it had back.
        if (now.current.started && locked === "no" && ["write", "paper"].includes(press.current))
          void go(now.current.place, { history: "none", still: true });
        else press.show(press.current);
      }
      if (latest.current.shown.months) measure();
    },
    key: (event: KeyboardEvent) => {
      if (locked === "no")
        latest.current.sheets?.shortcut(event, {
          ...hands,
          find: () =>
            void go({ view: "papers" }).then(() =>
              on().view("papers").querySelector("input")?.focus({ preventScroll: true }),
            ),
          leave: () => {
            if (on().current === "story" || cameFrom()) hands.leaveStory();
          },
          pass: passTo,
        });
    },
  });

  const beyond = (direction: 1 | -1): string | undefined => {
    const paper = latest.current.shown.paper;
    return direction > 0 ? paper?.after : paper?.before?.day;
  };
  const passTo = async (direction: 1 | -1, hand = 0) => {
    const day = beyond(direction);
    if (on().current === "paper" && day)
      await go(paperOf(day), { direction, hand, history: "replace" });
  };
  const paperHands = useHands({
    beside: (direction: 1 | -1) => {
      const day = beyond(direction);
      return day && `paper-${weekday(day)}`;
    },
    onPass: passTo,
    onPull: () => hands.write(),
  });

  useLayoutEffect(() => {
    const at = root.current as HTMLDivElement;
    const press = (stage.current = new Stage(at));
    const day = todayHere();
    now.current.today = day;
    setToday(day);
    const isDark =
      document.documentElement.dataset.theme === "night" ||
      (!document.documentElement.dataset.theme && dark());
    setNight(isDark);
    setAsksNight(isDark);
    setWide(press.wide);
    at.dataset.theme = document.body.dataset.theme = isDark ? "night" : "day";
    at.dataset.ready = "";
    const undo: (() => void)[] = [minds(at)];
    const listen = <K extends string>(
      target: EventTarget,
      name: K,
      run: (event: never) => void,
    ) => {
      target.addEventListener(name, run as EventListener);
      undo.push(() => target.removeEventListener(name, run as EventListener));
    };

    // The lock (spec 05): put on before anything here has read a thought.
    const isShut = isLocked();
    if (isShut) start.lock();
    else {
      stampSeen();
      void start.begin(arrivedFrom());
    }
    const html = document.documentElement;
    listen(document, "visibilitychange", () => {
      const seen = document.visibilityState === "visible";
      if (!seen) start.keepDraft();
      if (!seen) {
        // Out of sight, the cover goes on at once: it is what the app switcher shows.
        if (!html.dataset.lock) stampSeen();
        if (readLock()?.after != null) html.dataset.cover = "";
      } else {
        if (!html.dataset.lock) {
          if (isLocked()) start.lock();
          else stampSeen();
        }
        delete html.dataset.cover;
        // What the phone changed to while nothing here ran was not told.
        start.dark(false);
      }
      if (seen) start.tick();
    });
    // While it is on screen and open, the app keeps saying so: a page that is closed without a
    // word was still seen a moment ago.
    const beat = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (!html.dataset.lock) stampSeen();
      start.dark(true);
      start.tick();
    }, 10_000);
    undo.push(() => clearInterval(beat));
    listen(window, "pagehide", () => {
      start.keepDraft();
      if (!html.dataset.lock) stampSeen();
    });
    listen(window, "popstate", start.pop as (event: never) => void);
    listen(document, "keydown", start.key as (event: never) => void);
    // (Not at once: iOS has an app that is left in both for a moment, and takes its picture of it.)
    listen(matchMedia("(prefers-color-scheme: dark)"), "change", () =>
      setTimeout(() => start.dark(true), 300),
    );
    listen(window, "online", () => start.signal());
    listen(window, "offline", () => start.signal("lost"));
    if (!navigator.onLine) start.signal("lost");
    const sizes = new ResizeObserver(() => start.sized());
    sizes.observe(at);
    undo.push(() => sizes.disconnect());

    // What is not on the way to the cursor.
    undo.push(
      atRest(() => {
        undo.push(
          startSync(),
          onReach((reached) =>
            start.signal(reached ? undefined : navigator.onLine ? "server" : "lost"),
          ),
        );
        void start.whereabouts();
        if (!isLocked()) void start.passcode();
        if (isDemo() && demoMode() !== "bare")
          void import("@/components/demo/demo-slip").then((found) => setDemo(() => found.DemoSlip));
        void import("@/lib/edition/new-edition").then(({ newEditions, wantsHomeScreen }) => {
          undo.push(newEditions((take) => start.give(({ edition }) => edition(take))));
          if (wantsHomeScreen()) start.give(({ home }) => home());
        });
        void rest();
        // So is how many thoughts each day has, which takes a moment when there are many days.
        void import("@/lib/client/back").then(({ countDays }) => countDays());
      }),
    );
    return () => {
      for (const each of undo) each();
    };
    // Once: everything it starts asks for the newest of what it needs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The hands are on the paper whenever it is in the page.
  const paperThere = sheets !== undefined && locked !== "yes";
  useEffect(() => {
    if (!paperThere || !sheets) return;
    return sheets.takesHands(on().view("paper"), paperHands);
  }, [paperThere, sheets, paperHands]);

  const date = today ?? "2000-01-05";
  const paper = shown.paper ?? sheets?.guessPaper(date);
  /** A sheet, once there is something for it. One that breaks breaks alone. */
  const sheet = <T,>(
    name: string,
    has: T,
    made: (parts: Sheets, of: NonNullable<T>) => ReactNode,
  ) =>
    sheets &&
    locked !== "yes" &&
    (has || shown.broke === name) && (
      <sheets.Keeps
        name={name}
        today={date}
        of={has}
        isUnread={shown.broke === name}
        onAgain={hands.again}
      >
        {has && made(sheets, has)}
      </sheets.Keeps>
    );

  return (
    // (Its paper is the paper of the sheet on it: see `tint`.)
    <div className="stage paper-0" ref={root} suppressHydrationWarning>
      <WriteSheet
        today={today}
        words={words}
        count={count}
        line={line}
        rule={rule}
        onChange={onWords}
        onPrint={print}
        onPaper={hands.paper}
        beside={wide}
      />
      {sheet("paper", paper, (sheets, paper) => (
        <sheets.PaperSheet
          paper={paper}
          guess={!shown.paper}
          today={date}
          night={night}
          waiting={waiting}
          onWrite={hands.write}
          onPapers={hands.papers}
          onBack={hands.back}
          onStory={hands.story}
          onBeneath={hands.day}
        />
      ))}
      {sheet("story", shown.told, (sheets, told) => (
        <sheets.StorySheet
          key={told.row.id}
          told={told}
          today={date}
          back={shown.back ?? "Today"}
          leading={told.leads}
          onBack={hands.leaveStory}
          onCorrect={hands.correct}
          onLead={hands.lead}
          onThrowAway={hands.throwAway}
          onVersions={hands.versions}
        />
      ))}
      {sheet("papers", shown.months, (sheets, months) => (
        <sheets.PapersSheet
          months={months}
          today={date}
          across={across}
          reveal={shown.reveal}
          onWrite={hands.write}
          onToday={hands.paper}
          onBack={hands.back}
          onSettings={hands.settings}
          onDay={hands.day}
          onStory={hands.story}
        />
      ))}
      {sheet("back", shown.year, (sheets, year) => (
        <sheets.BackSheet
          page={year.page}
          year={year.year}
          today={date}
          onYear={
            year.before != null || year.year !== Number(date.slice(0, 4)) ? hands.year : undefined
          }
          onWrite={hands.write}
          onPapers={hands.papers}
          onFront={hands.paper}
          onDay={hands.day}
        />
      ))}
      {sheet("settings", shown.settings, (sheets) => (
        <sheets.SettingsSheet
          today={date}
          night={asksNight}
          onNight={hands.night}
          onClose={hands.papers}
          onPage={hands.page}
        />
      ))}
      {sheet("page", shown.page, (sheets, page) => (
        <sheets.SettingsPageSheet
          page={page}
          today={date}
          onPage={hands.page}
          onLeave={hands.leavePage}
          onSay={hands.say}
        />
      ))}
      {sheet("first", shown.first, (sheets) => (
        <sheets.First today={date} onWrite={hands.write} onDone={hands.cameIn} />
      ))}
      {sheet("lost", shown.lost, (sheets) => (
        <sheets.Lost today={date} onFront={hands.front} />
      ))}
      {sheets && locked !== "no" && <sheets.Lock today={date} onOpen={hands.opened} />}
      <div className="air" data-air aria-hidden="true" />
      <div className="slips" role="status">
        {sheets && locked === "no" && <sheets.Messages slip={slip} kept={kept} onGone={take} />}
      </div>
      {Demo && <Demo app={start} />}
      <div className="cover" aria-hidden="true">
        <p className={`name paper-${weekday(date)}`}>Feed</p>
      </div>
    </div>
  );
}

/**
 * The face that only the other sheets are set in. It is there before one is shown, or everything
 * on it would move when it came; a network that is slow is not waited for.
 */
const faces = () => Promise.race([document.fonts.load('19px "STIX Two Text"'), wait(1500)]);
