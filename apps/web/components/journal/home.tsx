"use client";

// The journal's first page: the composer, and under it the feed. Every thought here was read
// from the device's own store; the network is somebody else's business.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { SyncStatus } from "@feed/local";
import type { Thought } from "@feed/shared";
import { Composer } from "@/components/feed/composer";
import type { JournalFeed } from "@/components/feed/feed";
import { noteDraftHeight, releaseDraftRoom } from "@/lib/client/draft";
import { journal, kick, signOutDevice, startSync } from "@/lib/client/journal";
import { toThought } from "@/lib/journal/thought";
import { When } from "./when";

// The feed is drawn with the art toolkit, which the cursor does not wait for: it is fetched
// (from the device, once the app is installed) while the composer is already there.
const Feed = lazy(() => import("@/components/feed/feed").then((m) => ({ default: m.Feed })));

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
    if (document.readyState === "complete") start();
    else addEventListener("load", start, { once: true });
    return () => {
      wanted = false;
      stop?.();
      stopSync?.();
      removeEventListener("load", start);
    };
  }, []);

  /** What is in the composer and not yet kept as the draft, and the timer that will keep it. */
  const pending = useRef<{ text: string; timer?: ReturnType<typeof setTimeout> }>({ text: "" });
  /** The moment the next thought is stamped with, when it is not now. */
  const [when, setWhen] = useState<number>();
  const stamp = useCallback(
    async (body: string) => {
      const store = await journal();
      // Saved when this resolves: the thought and its operation are on the device together.
      // Nothing typed before the stamp is left waiting to be kept as a draft.
      clearTimeout(pending.current.timer);
      pending.current = { text: "" };
      const row = await store.createThought(
        { body, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, writtenAt: when },
        { fromDraft: true },
      );
      setFresh(toThought(row));
      setWhen(undefined);
      // From the first thought on, the device is asked to keep the journal for good (spec 16).
      void navigator.storage?.persist?.().catch(() => false);
      kick();
    },
    [when],
  );

  // A thought begun and not stamped is kept, and put back the next time the app is opened.
  const [draft, setDraft] = useState("");
  useEffect(() => {
    void journal()
      .then((store) => store.draft())
      .then(setDraft);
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
  }, []);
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

  const words = statusWords(status);
  const signOut = (
    <button
      type="button"
      className="leave"
      onClick={() => void leave(false)}
      disabled={leaving !== undefined}
    >
      sign out
    </button>
  );
  return (
    <>
      <h1 className="visually-hidden">Feed</h1>
      <Composer
        draft={draft}
        onStamp={(body) => void stamp(body)}
        onChange={typed}
        tools={<When moment={when} onChange={setWhen} />}
      />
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
      <Suspense>
        <Feed journal={{ fresh, onWaiting, tools: signOut }} />
      </Suspense>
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
