"use client";

// The journal's first page: the composer, and the newest thoughts on this device. Every
// thought here was read from the device's own store; the network is somebody else's business.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { SyncStatus, ThoughtRow } from "@feed/local";
import { Composer } from "@/components/feed/composer";
import { journal, kick, signOutDevice, startSync } from "@/lib/client/journal";

const SHOWN = 24;

// The thoughts are drawn with the art toolkit, which the cursor does not wait for: the list
// is fetched (from the device, once the app is installed) while the composer is already there.
const Latest = lazy(() => import("./latest").then((m) => ({ default: m.Latest })));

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
  const [rows, setRows] = useState<ThoughtRow[]>([]);
  const [fresh, setFresh] = useState<string>();
  const [status, setStatus] = useState<SyncStatus>();
  const [leaving, setLeaving] = useState<"asked" | "waiting" | "going">();
  /** How many changes from elsewhere are waiting to be shown, and the rows that would show them. */
  const [waiting, setWaiting] = useState(0);
  const arrived = useRef<ThoughtRow[]>([]);
  /** The thoughts written on this page, which are shown as they are written. */
  const mine = useRef(new Set<string>());

  useEffect(() => {
    let wanted = true;
    let stop: (() => void) | undefined;
    let stopSync: (() => void) | undefined;
    void journal().then((store) => {
      if (!wanted) return;
      const read = () =>
        void Promise.all([store.latest(SHOWN), store.status()]).then(([latest, now]) => {
          if (!wanted) return;
          setStatus(now);
          arrived.current = latest;
          // Nothing moves after it is painted: what came from another device waits in a
          // note until the owner asks for it. What the owner has just done is shown at once.
          setRows((shown) => {
            // What is older than everything on the page goes in beneath it, and moves nothing.
            const oldest = shown.at(-1)?.written_at ?? "";
            const fromElsewhere = latest.filter(
              (row) =>
                row.written_at > oldest &&
                !mine.current.has(row.id) &&
                !shown.some((old) => old.id === row.id),
            );
            if (shown.length === 0 || (fromElsewhere.length === 0 && sameWords(shown, latest)))
              return latest;
            setWaiting(fromElsewhere.length || 1);
            return shown;
          });
        });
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

  const stamp = useCallback(async (body: string) => {
    const store = await journal();
    // Saved when this resolves: the thought and its operation are on the device together.
    const row = await store.createThought({
      body,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    mine.current.add(row.id);
    // From the first thought on, the device is asked to keep the journal for good (spec 16).
    void navigator.storage?.persist?.().catch(() => false);
    setFresh(row.id);
    kick();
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

  const show = () => {
    setRows(arrived.current);
    setWaiting(0);
  };
  const words = statusWords(status);
  return (
    <>
      <h1 className="visually-hidden">Feed</h1>
      <div className="markers">
        <button
          type="button"
          className="leave"
          onClick={() => void leave(false)}
          disabled={leaving !== undefined}
        >
          sign out
        </button>
      </div>
      <Composer onStamp={(body) => void stamp(body)} />
      {waiting > 0 ? (
        <p key="arrived" className="sync-note">
          <button type="button" onClick={show}>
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
        <Latest rows={rows} fresh={fresh} />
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

/** Every thought on the page still says what it said: showing the newest would move nothing but by what the owner just wrote. */
function sameWords(shown: ThoughtRow[], latest: ThoughtRow[]): boolean {
  const now = new Map(latest.map((row) => [row.id, row]));
  return shown.every((row) => {
    const next = now.get(row.id);
    // Gone from the newest few because newer ones came in above it is not a change to it.
    return (
      !next ||
      (next.body === row.body &&
        next.edit_conflict === row.edit_conflict &&
        next.written_at === row.written_at)
    );
  });
}
