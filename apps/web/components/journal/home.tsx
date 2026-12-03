"use client";

// The journal's first page: the composer, and under it the feed. Every thought here was read
// from the device's own store; the network is somebody else's business.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { SyncStatus } from "@feed/local";
import type { Sketch } from "@feed/ink";
import type { Thought } from "@feed/shared";
import { Composer } from "@/components/feed/composer";
import type { JournalFeed } from "@/components/feed/feed";
import { noteDraftHeight, releaseDraftRoom } from "@/lib/client/draft";
import { journal, kick, signOutDevice, startSync } from "@/lib/client/journal";
import { atRest } from "@/lib/client/rest";
import { knownPlaceNames, notePlace, placeNames } from "@/lib/client/place-names";
import { writeSketch } from "@/lib/client/sketches";
import type * as Prompts from "@/lib/client/prompts";
import { distanceKm } from "@feed/shared/geo";
import type * as Place from "@/lib/client/where";
import { toThought } from "@/lib/journal/thought";
import { When } from "./when";

// The feed is drawn with the art toolkit, which the cursor does not wait for: it is fetched
// (from the device, once the app is installed) while the composer is already there.
const Feed = lazy(() => import("@/components/feed/feed").then((m) => ({ default: m.Feed })));
const ThoughtSheet = lazy(() =>
  import("./thought-sheet").then((m) => ({ default: m.ThoughtSheet })),
);
const Trash = lazy(() => import("./trash").then((m) => ({ default: m.Trash })));
const Settings = lazy(() => import("./settings").then((m) => ({ default: m.Settings })));
const SketchPad = lazy(() => import("./sketch-pad").then((m) => ({ default: m.SketchPad })));

/** The thought an address is of: `/t/<id>`. */
const thoughtIn = (path: string) => /^\/t\/([0-9a-f-]{36})$/.exec(path)?.[1];

/** What the page says about sync, in the owner's words. Empty when there is nothing to say. */
function statusWords(status: SyncStatus | undefined): string {
  if (!status) return "";
  const thoughts = (n: number) => (n === 1 ? "1 thought" : `${n} thoughts`);
  if (status.refused > 0)
    return `${thoughts(status.refused)} could not be sent, and ${status.refused === 1 ? "is" : "are"} kept here.`;
  if (status.signedOut) return `Sign in to send ${thoughts(status.unsent)}.`;
  if (status.unsent > 0) return `${thoughts(status.unsent)} waiting to be sent.`;
  if (status.unpacking) return "still unpacking older pages";
  return "";
}

export function Home() {
  const [fresh, setFresh] = useState<Thought>();
  const [status, setStatus] = useState<SyncStatus>();
  const [leaving, setLeaving] = useState<"asked" | "waiting" | "going">();
  /** How many days have changes from elsewhere waiting to be shown, and the way to show them. */
  const [waiting, setWaiting] = useState(0);
  const show = useRef(() => {});
  const onWaiting = useCallback<JournalFeed["onWaiting"]>((count, how) => {
    show.current = how;
    setWaiting(count);
  }, []);

  useEffect(() => {
    let wanted = true;
    let stop: (() => void) | undefined;
    let stopSync: (() => void) | undefined;
    void journal().then((store) => {
      if (!wanted) return;
      const read = () => void store.status().then((now) => wanted && setStatus(now));
      stop = store.onChange(read);
      read();
    });
    // The worker starts when the page is at rest: nothing of sync is on the way to the cursor.
    const start = () => {
      if (wanted) stopSync = startSync();
    };
    const never = atRest(start);
    return () => {
      wanted = false;
      stop?.();
      stopSync?.();
      never();
    };
  }, []);

  /** What is in the composer and not yet kept as the draft, and the timer that will keep it. */
  const pending = useRef<{ text: string; timer?: ReturnType<typeof setTimeout> }>({ text: "" });
  /** The pad is open; what has been drawn on it; and whether anything has. */
  const [drawing, setDrawing] = useState(false);
  const sketch = useRef<Sketch>(undefined);
  const [sketched, setSketched] = useState(false);
  const drew = useCallback((made: Sketch | undefined) => {
    sketch.current = made;
    setSketched(made !== undefined);
  }, []);
  /** Where the next thought will be stamped, when place is on and the device knows. */
  const [where, setWhere] = useState<string>();
  /** The owner's other places near where the device is: each a press of the chip away (spec 10). */
  const [nearby, setNearby] = useState<{ id: string; name: string }[]>([]);
  /**
   * Which the thought being written is stamped with: 0, where the device says it is; then
   * each of the places nearby; and last, none.
   */
  const [choice, setChoice] = useState(0);
  const placeless = choice > nearby.length;
  const chosen = choice > 0 ? nearby[choice - 1] : undefined;
  /** The device's sense of place: fetched when the page is at rest, not on the way to the cursor. */
  const place = useRef<typeof Place>(undefined);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let wanted = true;
    const start = async () => {
      const where = await import("@/lib/client/where");
      if (!wanted) return;
      place.current = where;
      const read = () => {
        const now = where.whereNow();
        setWhere(now?.name);
        if (!now) return setNearby([]);
        // The owner's places within a kilometre, but for the one a thought here goes to anyway.
        void journal()
          .then((store) => store.placesNear(now.lat, now.lng))
          .then((near) => {
            if (!wanted) return;
            const first = near[0];
            const taken =
              first &&
              distanceKm(now.lat, now.lng, first.lat as number, first.lng as number) <= 0.15;
            setNearby(
              near.slice(taken ? 1 : 0, taken ? 5 : 4).map(({ id, name }) => ({ id, name })),
            );
          });
      };
      stop = where.onWhere(read);
      // Asked only if place is on and this device may ask.
      await where.seek();
      read();
    };
    const never = atRest(() => void start());
    void placeNames();
    return () => {
      wanted = false;
      never();
      stop?.();
    };
  }, []);
  /** The earlier thought the next one answers (spec 13), with the line that says so. */
  const [reply, setReply] = useState<{ id: string; line: string }>();
  const answer = useCallback(async (row: { id: string; local_date: string; body: string }) => {
    // Fetched when first wanted: answering is not on the way to the cursor.
    const { lineOf, noteAnswer } = await import("@/lib/client/answers");
    noteAnswer(row);
    setReply({ id: row.id, line: lineOf(row) });
    // Once the sheet it was asked from has closed, the cursor is in the composer.
    requestAnimationFrame(() => document.getElementById("thought")?.focus());
  }, []);
  /** The card from the prompt deck that the composer is showing (spec 13), and the deck it is drawn from. */
  const [card, setCard] = useState<{ id: string; text: string }>();
  const cards = useRef<{
    mode: string;
    all: { id: string; text: string; is_builtin: boolean }[];
    draw?: (typeof Prompts)["draw"];
  }>({ mode: "off", all: [] });
  /** Reads the deck as it now is. `open`: the app has just been opened, which is when "sometimes" is decided. */
  const dealt = useCallback(async (open: boolean) => {
    const { deck, draw, SOMETIMES } = await import("@/lib/client/prompts");
    const { mode, cards: all } = await deck();
    cards.current = { mode, all, draw };
    setCard((now) => {
      // Asked for by name (a nudge was tapped): a card, however often they are shown.
      if (open && all.length > 0 && location.search.includes("card=1")) return draw(all);
      if (mode === "off" || all.length === 0) return undefined;
      // A card in hand stays, if it is still in the deck.
      if (now && all.some((each) => each.id === now.id)) return now;
      if (open && mode === "sometimes" && Math.random() >= SOMETIMES) return undefined;
      return !open && mode === "sometimes" ? undefined : draw(all);
    });
  }, []);
  useEffect(() => atRest(() => void dealt(true)), [dealt]);
  const another = () => setCard((now) => cards.current.draw?.(cards.current.all, now?.id));
  /** The moment the next thought is stamped with, when it is not now. */
  const [when, setWhen] = useState<number>();
  const stamp = useCallback(
    async (body: string) => {
      const store = await journal();
      // Saved when this resolves: the thought and its operation are on the device together.
      // Nothing typed before the stamp is left waiting to be kept as a draft.
      clearTimeout(pending.current.timer);
      pending.current = { text: "" };
      // A sketch is written down off the main thread, and saved with the thought that carries it.
      const drawn = sketch.current;
      const now = placeless || when !== undefined ? undefined : place.current?.whereNow();
      const here = now && chosen ? { ...now, name: chosen.name, place_id: chosen.id } : now;
      const row = await store.createThought(
        {
          body,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          writtenAt: when,
          sketch: drawn && { data: await writeSketch(drawn), aspect: drawn.aspect },
          // A thought given another moment was not written here and now.
          where: here,
          reply_to: reply?.id,
          // Written under the card that is showing, unless it is an answer to a thought.
          prompt_id: reply ? undefined : card?.id,
        },
        { fromDraft: true },
      );
      if (here && row.place_id) notePlace(row.place_id, here.name);
      // No fix yet: one that comes within thirty seconds completes the stamp.
      else if (!placeless && when === undefined && place.current?.allowedHere())
        place.current.stampedWithout(row.id);
      setChoice(0);
      setReply(undefined);
      // The next thought has another card, where there is always one.
      setCard((now) =>
        cards.current.mode === "always"
          ? cards.current.draw?.(cards.current.all, now?.id)
          : undefined,
      );
      sketch.current = undefined;
      setSketched(false);
      setDrawing(false);
      setFresh(toThought(row, knownPlaceNames()));
      setWhen(undefined);
      // From the first thought on, the device is asked to keep the journal for good (spec 16).
      void navigator.storage?.persist?.().catch(() => false);
      kick();
    },
    [when, placeless, chosen, reply, card],
  );

  // A thought begun and not stamped is kept, and put back the next time the app is opened.
  const [draft, setDraft] = useState("");
  useEffect(() => {
    // Words handed over in the address (`/new?text=…`) come before a draft that was kept; an
    // earlier thought named there (`/?reply=…`) is the one being answered.
    const asked = new URLSearchParams(location.search);
    const [given, answering] = [asked.get("text"), asked.get("reply")];
    if (given !== null || answering !== null) history.replaceState(null, "", "/");
    void journal().then(async (store) => {
      setDraft(given || (await store.draft()));
      const earlier = answering ? await store.get(answering) : undefined;
      if (earlier && !earlier.deleted_at) void answer(earlier);
    });
    // What was typed in the last moment is not left to a timer when the app is put away.
    const flush = () => {
      if (pending.current.timer === undefined) return;
      clearTimeout(pending.current.timer);
      pending.current.timer = undefined;
      void journal().then((store) => store.saveDraft(pending.current.text));
    };
    const onHidden = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onHidden);
    addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      removeEventListener("pagehide", flush);
    };
  }, [answer]);
  const typed = useCallback((text: string, height: number) => {
    releaseDraftRoom();
    noteDraftHeight(text, height);
    pending.current.text = text;
    clearTimeout(pending.current.timer);
    // An emptied field has just been stamped, and the draft went with the thought.
    if (!text) return;
    pending.current.timer = setTimeout(() => {
      pending.current.timer = undefined;
      void journal().then((store) => store.saveDraft(text));
    }, 300);
  }, []);

  const leave = async (anyway: boolean) => {
    const store = await journal();
    if (!anyway && (await store.status()).unsent > 0) return setLeaving("asked");
    setLeaving("going");
    await signOutDevice();
    location.replace("/signin");
  };
  // Waiting for the outbox to empty before going: the page hears when it has.
  useEffect(() => {
    if (leaving === "waiting" && status?.unsent === 0) void leave(true);
  }, [leaving, status]);

  // A thought open on its own. Its address is `/t/<id>`, so that it can be come back to;
  // the feed stays where it is underneath.
  const [opened, setOpened] = useState<string>();
  const pushed = useRef(false);
  useEffect(() => {
    const fromAddress = () => setOpened(thoughtIn(location.pathname));
    fromAddress();
    addEventListener("popstate", fromAddress);
    return () => removeEventListener("popstate", fromAddress);
  }, []);
  const open = useCallback((id: string) => {
    history.pushState(null, "", `/t/${id}`);
    pushed.current = true;
    setOpened(id);
  }, []);
  const close = useCallback(() => {
    if (!thoughtIn(location.pathname)) return setOpened(undefined);
    // Back to where the owner was; or, opened by its address, to the journal.
    if (pushed.current) history.back();
    else {
      history.replaceState(null, "", "/");
      setOpened(undefined);
    }
    pushed.current = false;
  }, []);

  // Thrown away, a thought can be taken back for six seconds from a note.
  const [thrown, setThrown] = useState<{ id: string }>();
  useEffect(() => {
    if (!thrown) return;
    const timer = setTimeout(() => setThrown(undefined), 6000);
    return () => clearTimeout(timer);
  }, [thrown]);
  /** Counts up just before the owner changes a thought here, so that the feed shows the change as it comes. */
  const [changing, setChanging] = useState(0);
  const mine = useCallback(() => setChanging((n) => n + 1), []);
  const throwAway = useCallback(
    async (id: string) => {
      mine();
      await (await journal()).deleteThought(id);
      setThrown({ id });
      kick();
    },
    [mine],
  );
  const takeBack = async () => {
    if (!thrown) return;
    mine();
    await (await journal()).restoreThought(thrown.id);
    setThrown(undefined);
    kick();
  };
  const unpacked = status !== undefined && !status.unpacking;
  // Today's date in an earlier year: how many years back the nearest is, unless the owner
  // has said not today. Looked for when the page is at rest; it is offered, never pressed.
  const [past, setPast] = useState<number>();
  useEffect(() => {
    let wanted = true;
    const look = async () => {
      const { onThisDay, today } = await import("@/lib/client/explore");
      const date = today();
      if (!wanted || localStorage.getItem("fd-on-this-day") === date) return;
      const [nearest] = await onThisDay(date);
      if (wanted && nearest) setPast(Number(date.slice(0, 4)) - nearest.year);
    };
    const never = atRest(() => void look());
    return () => {
      wanted = false;
      never();
    };
    // Looked for again when a first sync has brought the journal to this device.
  }, [unpacked]);
  const notToday = () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    localStorage.setItem(
      "fd-on-this-day",
      `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    );
    setPast(undefined);
  };
  const [trash, setTrash] = useState(false);
  const [settings, setSettings] = useState(false);

  const words = statusWords(status);
  const signOut = (
    <>
      <button type="button" className="leave" onClick={() => setSettings(true)}>
        settings
      </button>
      <button type="button" className="leave" onClick={() => setTrash(true)}>
        trash
      </button>
      <button
        type="button"
        className="leave"
        onClick={() => void leave(false)}
        disabled={leaving !== undefined}
      >
        sign out
      </button>
    </>
  );
  return (
    <>
      <h1 className="visually-hidden">Feed</h1>
      <Composer
        draft={draft}
        onStamp={(body) => void stamp(body)}
        onChange={typed}
        wordless={sketched}
        hint={
          reply ? (
            <>
              <span className="answering-line">{`answering ${reply.line}`}</span>
              <button
                type="button"
                className="leave"
                aria-label="Not answering it"
                onClick={() => setReply(undefined)}
              >
                ×
              </button>
            </>
          ) : (
            card && (
              <span className="card-hint">
                {/* A new element for each card, so that it turns as it comes. */}
                <button
                  key={card.id}
                  type="button"
                  className="card"
                  aria-label={`${card.text} Draw another card`}
                  onClick={another}
                >
                  {card.text}
                </button>
                <button
                  type="button"
                  className="leave"
                  aria-label="No card for this thought"
                  onClick={() => setCard(undefined)}
                >
                  ×
                </button>
              </span>
            )
          )
        }
        tools={
          <>
            <When moment={when} onChange={setWhen} />
            <button
              type="button"
              className="chip"
              aria-pressed={drawing}
              onClick={() => setDrawing((open) => !open)}
            >
              sketch
            </button>
            {/* The place that will be stamped; pressed, this thought goes without one. */}
            {where && when === undefined && (
              <button
                key={`${where}|${choice}`}
                type="button"
                className="chip place-chip"
                aria-pressed={!placeless}
                aria-label={
                  (placeless ? "No place on this thought. " : `At ${chosen?.name ?? where}. `) +
                  (placeless
                    ? `Stamp it at ${where}`
                    : choice < nearby.length
                      ? `Stamp it at ${nearby[choice]?.name} instead`
                      : "Leave the place off this thought")
                }
                onClick={() => setChoice((now) => (now > nearby.length ? 0 : now + 1))}
              >
                {placeless ? "no place" : (chosen?.name ?? where)}
              </button>
            )}
          </>
        }
      />
      {drawing && (
        <Suspense>
          <SketchPad onChange={drew} />
        </Suspense>
      )}
      <div className="note-line">
        {waiting > 0 ? (
          <p key="arrived" className="sync-note">
            <button type="button" onClick={() => show.current()}>
              {waiting === 1 ? "1 change" : `${waiting} changes`} from another device: show
            </button>
          </p>
        ) : (
          <p
            key={words}
            className="sync-note"
            role="status"
            data-state={status && !status.unpacking ? "ready" : "unpacking"}
          >
            {words}
          </p>
        )}
      </div>
      {/* Under the note, on a line of their own (beside it they ran into what it says on a
          phone): the ways into the rest of the journal, and what today's date once held. */}
      <div className="ways-line">
        {past && (
          <p className="past">
            {/* Short, so that it and the ways beside it fit a phone; said in full to whoever asks. */}
            <a
              className="leave"
              href="/explore?door=today"
              aria-label={`on this day, ${past === 1 ? "a year" : `${past} years`} ago`}
            >
              on this day
            </a>
            <button type="button" className="leave" aria-label="Not today" onClick={notToday}>
              ×
            </button>
          </p>
        )}
        <p className="ways">
          <a className="leave" href="/search">
            search
          </a>
          <a className="leave" href="/explore">
            explore
          </a>
          <a className="leave" href="/almanac">
            almanac
          </a>
        </p>
        {/* And what is the owner's own: on the same line where there is room, under it on a phone. */}
        <p className="ways own">{signOut}</p>
      </div>
      <Suspense>
        <Feed
          journal={{
            fresh,
            onWaiting,
            changing,
            onOpen: open,
            onThrowAway: (id) => void throwAway(id),
          }}
        />
      </Suspense>
      {opened && (
        <Suspense>
          <ThoughtSheet
            key={opened}
            id={opened}
            onClose={close}
            onChange={mine}
            onDeleted={(row) => setThrown({ id: row.id })}
            onReply={(row) => {
              close();
              void answer(row);
            }}
          />
        </Suspense>
      )}
      {trash && (
        <Suspense>
          <Trash onClose={() => setTrash(false)} onChange={mine} />
        </Suspense>
      )}
      {settings && (
        <Suspense>
          <Settings
            onClose={() => {
              setSettings(false);
              // The deck may have been changed there.
              void dealt(false);
            }}
          />
        </Suspense>
      )}
      {thrown && (
        <div className="sticky-note asking" role="status">
          <p>Thrown away.</p>
          <button type="button" onClick={() => void takeBack()}>
            undo
          </button>
        </div>
      )}
      {(leaving === "asked" || leaving === "waiting") && (
        <div className="sticky-note asking" role="alert">
          <p>
            {status?.unsent === 1 ? "1 thought has" : `${status?.unsent ?? 0} thoughts have`} not
            been sent yet. Signing out takes them off this device.
          </p>
          <button
            type="button"
            disabled={leaving === "waiting"}
            onClick={() => {
              setLeaving("waiting");
              kick();
            }}
          >
            {leaving === "waiting" ? "waiting…" : "wait for them"}
          </button>
          <button type="button" onClick={() => void leave(true)}>
            sign out anyway
          </button>
        </div>
      )}
    </>
  );
}
