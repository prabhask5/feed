// What can be done with the story on show (spec 07): new words over the old ones, the lead of its day,
// and away with it. It comes with the sheets: the first page has no room for it, nor a story.
import { correct as printOver, type Stage } from "@feed/press";
import { journal, kick } from "@/lib/client/journal";
import { type Place, samePlace } from "@/lib/edition/address";
import type { MESSAGES, SlipOf } from "@/lib/edition/messages";
import type { Told } from "@/lib/edition/read";

/** What the app lends them. */
interface Tools {
  on: () => Stage;
  now: { mine: Set<string>; flying: number };
  told: () => Told | undefined;
  /** The place that one came from. */
  from: () => Place | undefined;
  paperOf: (day?: string) => Place;
  give: (make: (words: typeof MESSAGES) => SlipOf) => void;
  take: (what: string | SlipOf) => void;
  go: (to: Place, by: { tear: true; history?: "replace" }) => Promise<void>;
  prepare: (to: Place) => Promise<() => void>;
  bring: (moved: boolean) => Promise<void>;
  again: () => void;
}

export function deeds({
  on,
  now,
  told: onShow,
  from: cameFrom,
  paperOf,
  give,
  take,
  go,
  prepare,
  bring,
  again,
}: Tools) {
  /** `version`: the one the words were written over. `close` puts their field away. */
  const correct = async (body: string, version: number, close: () => void) => {
    const told = onShow();
    if (!told) return;
    const { row, refused } = told;
    const store = await journal();
    now.mine.add(row.id);
    // (Before it is sent: the server may refuse this one too, and that is said.)
    take("refused");
    if (refused?.op.kind === "thought.create")
      // The server never had it: it is sent again as it now reads, and is no correction.
      await store.rewrite(refused, body);
    else {
      if (refused) await store.dropDeadLetter(refused.n);
      await store.editThought(row.id, { body }, version);
      // Whoever corrects what was thrown away meanwhile on another device wants to keep it.
      if (row.deleted_at) await store.restoreThought(row.id);
    }
    await store.keepCorrection(row.id);
    kick();
    const apply = await prepare({ view: "story", id: row.id });
    await on().next(() =>
      printOver(on().view("story"), () => {
        apply();
        close();
      }),
    );
  };

  const lead = async () => {
    const id = onShow()?.row.id;
    if (!id) return;
    now.mine.add(id);
    await (await journal()).lead(id, true);
    kick();
    (await prepare({ view: "story", id }))();
  };

  /** Says that it is, here or on another device, and takes it back. */
  const thrownAway = async (id: string) => {
    // It may be had back in another way, or on another device: then there is nothing to say.
    const store = await journal();
    let said: SlipOf | undefined;
    const stop = store.onChange(async () => {
      if ((await store.get(id))?.deleted_at !== null) return;
      stop();
      if (said) take(said);
    });
    setTimeout(stop, 10_000);
    const undo = async () => {
      await store.restoreThought(id);
      kick();
      if (on().current === "paper") await bring(true);
      again();
    };
    give((words) => (said = words.thrownAway(id, () => void undo())));
  };

  const throwAway = async () => {
    const told = onShow();
    if (!told) return;
    const { id, local_date: day } = told.row;
    now.mine.add(id);
    const store = await journal();
    now.flying++;
    await store.deleteThought(id);
    kick();
    const from = cameFrom();
    const to: Place = from?.view === "papers" ? from : paperOf(day);
    const back = from && samePlace(from, to);
    await go(to, { tear: true, ...(back ? {} : { history: "replace" }) });
    void thrownAway(id);
    now.flying--;
    again();
  };

  return { correct, lead, thrownAway, throwAway };
}
