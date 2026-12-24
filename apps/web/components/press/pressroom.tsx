"use client";

// The pressroom: the stage on invented thoughts, and every movement of the press by itself, as
// fast as it is or slowed down to look at (spec 23).
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { fitHeadline, roll, setPace, Stage, typeset, wait } from "@feed/press";
import { GUESS, onDay, STORIES, type Story, TODAY, written } from "./sample";
import { BackSheet, PaperSheet, PapersSheet, StorySheet, WriteSheet } from "./sheets";

const YESTERDAY = "2026-12-22";
const HERE = "11:02 pm, at home, full moon";
/** How long the wait is that the reading movements show. */
const SLOW_READ = 1900;

const MOTIONS = {
  Writing: { print: "Print it", fit: "The headline fits itself" },
  "Getting about": {
    unfold: "Write to today’s paper",
    story: "A story opens and closes",
    turn: "Front page to back page",
    pile: "The paper goes on the pile",
    beneath: "Yesterday’s paper",
    night: "Night spreads from the moon",
  },
  "While something is read": {
    "read-paper": "A paper",
    "read-papers": "The papers",
    "read-back": "The back page",
  },
  "While there is nothing": { first: "An empty page, then the first thought" },
} as const;
type Groups = typeof MOTIONS;
type Motion = { [G in keyof Groups]: keyof Groups[G] }[keyof Groups];

/** What is on the sheets. */
interface Shown {
  stories: Story[];
  day: string;
  story: Story;
  theme: "day" | "night";
  /** The words of the paper have not been read yet. */
  guessing: boolean;
}
const atFirst = (): Shown => ({
  stories: STORIES,
  day: TODAY,
  story: onDay(TODAY)[1] as Story,
  theme: "day",
  guessing: false,
});

export function Pressroom() {
  const [shown, setShown] = useState(atFirst);
  const [chosen, setChosen] = useState<Motion>("print");
  const [ready, setReady] = useState(false);
  const [slow, setSlow] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const press = useRef<Stage>(null);
  const words = useRef<HTMLTextAreaElement>(null);
  const count = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  /** The motion that plays. One that is no longer it stops at its next step. */
  const playing = useRef(0);

  useEffect(() => {
    const root = stage.current as HTMLDivElement;
    const turn = playing;
    press.current = new Stage(root);
    // The typefaces first: what is measured and drawn before them would have to be done again.
    void document.fonts.ready.then(() => {
      press.current?.show("paper");
      setReady(true);
    });
    return () => {
      turn.current++;
      setPace(1);
    };
  }, []);

  async function play(motion: Motion): Promise<void> {
    const mine = ++playing.current;
    const on = press.current as Stage;
    const root = on.root;
    const area = words.current as HTMLTextAreaElement;
    const quiet = line.current as HTMLParagraphElement;
    const number = count.current as HTMLSpanElement;

    let storiesNow = STORIES;

    /** Changes what is on the sheets, at once. */
    const set = (change: Partial<Shown>) =>
      flushSync(() => setShown((was) => ({ ...was, ...change })));
    const pause = async (ms: number) => {
      await wait(ms);
      if (mine !== playing.current) throw new Superseded();
    };
    const step = (movement: () => Promise<void>) => on.next(movement);
    const inPaper = (selector: string) => on.view("paper").querySelector(selector) as HTMLElement;
    const icon = () => on.place(on.view("write").querySelector("[data-paper-icon]") as Element);
    /** Where a day's paper is among the papers. */
    const inPile = (day: string) => {
      const papers = on.view("papers");
      const was = papers.hidden;
      papers.hidden = false;
      const tile = papers.querySelector(`[data-day="${day}"]`) as HTMLElement;
      const place = on.place(tile);
      papers.hidden = was;
      return place;
    };
    const write = async (text: string) => {
      for (let i = 2; i < text.length + 2; i += 2) {
        area.value = text.slice(0, i);
        fitHeadline(area);
        await pause(26);
      }
    };
    const print = async () => {
      const text = area.value;
      let said: Promise<void> | undefined;
      await step(() =>
        on.printThought(
          area,
          on.view("write").querySelector("[data-paper-icon]") as Element,
          () => {
            storiesNow = [...storiesNow, written(text)];
            set({ stories: storiesNow });
            area.value = "";
            area.style.fontSize = "";
            said = typeset(quiet, "Printed. Page one.");
          },
        ),
      );
      void roll(number, String(onDay(TODAY, storiesNow).length));
      await said;
      await pause(900);
      void typeset(quiet, HERE);
    };
    /** Shows a sheet at once, with nothing on its way. */
    const begin = (view: string, change: Partial<Shown> = {}) => {
      storiesNow = change.stories ?? STORIES;
      set({ ...atFirst(), ...change });
      area.value = "";
      area.style.fontSize = "";
      number.textContent = String(onDay(TODAY, storiesNow).length);
      quiet.textContent = HERE;
      for (const scroll of root.querySelectorAll("[data-scroll]")) scroll.scrollTop = 0;
      on.show(view);
    };
    const read = async (view: "paper" | "papers" | "back") => {
      begin(view, { guessing: view === "paper" });
      const ready = wait(SLOW_READ).then(() => {
        if (mine === playing.current) set({ guessing: false });
      });
      await step(() => on.read(view, ready));
      await pause(300);
    };

    const motions: Record<Motion, () => Promise<void>> = {
      print: async () => {
        begin("write");
        await write("Every song sounds better when you’re the one who found it.");
        await pause(500);
        await print();
      },
      fit: async () => {
        begin("write");
        await write("Snow.");
        await pause(500);
        await write("Snow. It makes the whole street hold its breath.");
        await pause(500);
        await write(
          "Snow. It makes the whole street hold its breath, and then somebody’s dog comes out and has the best four minutes of the year.",
        );
        await pause(900);
      },
      unfold: async () => {
        begin("write");
        await pause(600);
        await step(() => on.unfold("paper", icon()));
        await pause(1300);
        await step(() => on.freshSheet("write"));
      },
      story: async () => {
        begin("paper");
        await pause(700);
        const id = (onDay(TODAY)[1] as Story).id;
        const item = () => inPaper(`[data-story="${id}"]`);
        await step(() => on.openStory("story", item()));
        await pause(1200);
        await step(() => on.closeStory("paper", item));
      },
      turn: async () => {
        begin("paper");
        await pause(700);
        await step(() => on.turnTo("back", 1));
        await pause(900);
        await step(() => on.turnTo("paper", -1));
      },
      pile: async () => {
        begin("paper");
        await pause(700);
        await step(() => on.foldOnto("papers", () => inPile(TODAY)));
        await pause(1000);
        await step(async () => {
          const from = inPile("2026-12-21");
          set({ day: "2026-12-21" });
          await on.unfold("paper", from);
        });
        await pause(500);
      },
      beneath: async () => {
        begin("paper");
        await pause(500);
        // The sheet is scrolled, and not the page that the stage is on.
        const scroll = inPaper("[data-scroll]");
        scroll.scrollTo({ top: scroll.scrollHeight, behavior: "smooth" });
        await pause(800);
        await step(() => on.bringUp(() => set({ day: YESTERDAY }), inPaper("[data-beneath]")));
        await pause(500);
      },
      night: async () => {
        begin("paper");
        await pause(800);
        await step(() => on.spread("night", () => set({ theme: "night" })));
        await pause(1300);
        await step(() => on.spread("day", () => set({ theme: "day" })));
      },
      "read-paper": () => read("paper"),
      "read-papers": () => read("papers"),
      "read-back": () => read("back"),
      first: async () => {
        begin("paper", { stories: STORIES.filter((story) => story.day !== TODAY) });
        await pause(3000);
        await step(() => on.freshSheet("write"));
        await write("Somebody’s cat has a job at the newsstand.");
        await pause(350);
        await print();
        await step(() => on.unfold("paper", icon()));
      },
    };

    root.dataset.playing = motion;
    try {
      // Whatever still moves arrives first.
      await step(async () => {});
      if (mine === playing.current) await motions[motion]();
    } catch (error) {
      if (!(error instanceof Superseded)) throw error;
    } finally {
      if (mine === playing.current) delete root.dataset.playing;
    }
  }

  const start = (motion: Motion) => {
    setChosen(motion);
    void play(motion);
  };
  const { stories, day, story, theme, guessing } = shown;

  return (
    <div className="pressroom">
      <div>
        {/* What is on the stage is to be looked at: its buttons are pressed by the movements. */}
        <div className="stage" ref={stage} data-theme={theme} data-ready={ready || undefined} inert>
          <WriteSheet day={TODAY} words={words} count={count} line={line} />
          <PaperSheet
            day={day}
            stories={guessing ? GUESS : onDay(day, stories)}
            before={
              day === TODAY
                ? { day: YESTERDAY, label: "Yesterday, Tuesday", count: onDay(YESTERDAY).length }
                : undefined
            }
            edition={day !== TODAY ? "Final" : theme === "night" ? "Night" : "Late"}
          />
          <StorySheet story={story} />
          <PapersSheet today={TODAY} stories={stories} />
          <BackSheet today={TODAY} />
          <div className="air" data-air aria-hidden="true" />
        </div>
        <div className="controls">
          <button type="button" className="key" onClick={() => start(chosen)}>
            Again
          </button>
          <button
            type="button"
            className="key"
            aria-pressed={slow}
            onClick={() => {
              setPace(slow ? 1 : 5);
              setSlow(!slow);
              void play(chosen);
            }}
          >
            Slow motion
          </button>
        </div>
      </div>
      <div className="motions">
        {Object.entries(MOTIONS).map(([group, motions]) => (
          <section key={group} aria-label={group}>
            <h3>{group}</h3>
            {Object.entries(motions).map(([motion, name]) => (
              <button
                type="button"
                key={motion}
                aria-pressed={chosen === motion}
                onClick={() => start(motion as Motion)}
              >
                {name}
              </button>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

/** Another motion was chosen while this one played. */
class Superseded extends Error {}
