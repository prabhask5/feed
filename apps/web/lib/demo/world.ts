// Everything around the app in demo mode (spec 18): an invented journal, a server that keeps it, a
// place on the map and a network that can be taken away. The app itself does not know the difference.
import { type Settings, Store } from "@feed/local";
import { readLock, writeLock } from "@/lib/client/lock";
import type { Theme } from "@/lib/client/theme";
import { allowedHere } from "@/lib/client/where";
import { todayHere } from "@/lib/edition/today";
import type { DemoAsk, DemoTold, Journal, Written } from "@/workers/demo.worker";
import { lookedAt, passcode, serve, server } from "./server";

/** The demo's passcode as a device keeps it, so that its lock can be switched on. */
const VERIFIER =
  "$argon2id$v=19$m=32768,t=2,p=1$ZmVlZC1kZW1vLXNhbHQtMQ$SSk4vP4RiYGM2av4JrszNe7f6+NW3nWbcsNi/S8N0p8";
/** A lock like that of somebody who signed in a while ago, with the demo's first passcode. */
export function freshLock(): void {
  sessionStorage.removeItem("fd-demo-code");
  Object.assign(server, { fails: 0, until: 0 });
  writeLock({
    verifier: VERIFIER,
    shape: { kind: "digits", length: passcode.now.length },
    after: null,
    version: 1,
    stale: false,
    fails: 0,
    until: 0,
  });
}

/** Which journal the page is opened with the next time. After that it is the ten years again. */
const NEXT = "fd-demo-journal";
let journal: Journal = "years";
export const nextJournal = (next: Journal) => sessionStorage.setItem(NEXT, next);
/** What is in it beside the invented thoughts, on this page and those after it. */
const WRITTEN = "fd-demo-written";
export const nextWritten = (written: Written[]) =>
  sessionStorage.setItem(WRITTEN, JSON.stringify(written));

/** How long the next page is on its way, on a network that is hardly there. */
const SLOW = "fd-demo-slow";
export const nextSlow = (ms: number) => sessionStorage.setItem(SLOW, String(ms));

/** Spoils what the device has of a day, or mends it: the page that shows it breaks. */
export async function spoil(store: Store, day: string, is: boolean): Promise<void> {
  const rows = store.db.transaction("thoughts", "readwrite").objectStore("thoughts");
  await new Promise((done) => {
    rows.transaction.oncomplete = done;
    const found = rows.index("page_at").getAll(IDBKeyRange.bound([day], [day, []]));
    found.onsuccess = () => {
      // (A clock that there is none of: what reads the page fails, and nothing else looks at it.)
      for (const { was, ...row } of found.result as { tz: string; was?: string }[])
        rows.put(is ? { ...row, tz: "Nowhere", was: row.tz } : { ...row, tz: was ?? row.tz });
    };
  });
}

let worker: Worker | undefined;
let asked = 0;
const waiting = new Map<number, (answer: unknown) => void>();
/** The worker that keeps the thoughts, and what it answers. */
function thoughts(): Worker {
  if (worker) return worker;
  worker = new Worker("/demo/workers/demo.js");
  worker.addEventListener("message", ({ data }: MessageEvent<DemoTold>) => {
    if (typeof data === "string") return;
    waiting.get(data.id)?.(data.answer);
    waiting.delete(data.id);
  });
  return worker;
}
/** Has something happen on the invented server, or asks it something. */
export function world(what: DemoAsk): Promise<unknown> {
  const id = ++asked;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    thoughts().postMessage({ ...what, id });
  });
}

/** The network can be taken away by hand. When there really is none, there is none here either. */
let cut = false;
const network = Object.getOwnPropertyDescriptor(Navigator.prototype, "onLine")?.get;
const online = () => !cut && network?.call(navigator) !== false;
const tell = () => {
  server.away = !online();
  void world({ kind: "signal", there: online() });
};
export function signal(there: boolean): void {
  cut = !there;
  tell();
  dispatchEvent(new Event(online() ? "online" : "offline"));
}

/** Whether the invented phone says where it is. */
export const whereabouts = { refuse: false };

let ready = false;
/** Puts the invented server, network and map in the place of the browser's own. */
export function makeWorld(): void {
  if (ready) return;
  ready = true;
  serve((what, id) => world({ kind: "ask", what, of: id }));
  if (!readLock()) freshLock();
  Object.defineProperty(navigator, "onLine", { get: online, configurable: true });
  for (const name of ["online", "offline"])
    addEventListener(name, (event) => event.isTrusted && tell());
  if (!online()) tell();
  Object.defineProperty(navigator, "credentials", { value: lookedAt, configurable: true });
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (found: (at: unknown) => void, not: (why: unknown) => void) =>
        void setTimeout(
          () =>
            whereabouts.refuse
              ? not({ code: 1, message: "refused" })
              : found({ coords: { latitude: 35.0116, longitude: 135.7712, accuracy: 40 } }),
          500,
        ),
    },
  });
}

/** Holds the store of this tab, and takes away those of tabs that are closed. */
async function sweep(name: string): Promise<void> {
  void navigator.locks.request(name, () => new Promise(() => {}));
  for (const { name: other } of await indexedDB.databases())
    if (other?.startsWith("feed-demo") && other !== name)
      await navigator.locks.request(other, { ifAvailable: true }, (free) =>
        free ? Store.destroy(other) : undefined,
      );
}

/** Opens the demo's store, made afresh, with the journal that was asked for. */
export async function openDemo(name: string): Promise<Store> {
  makeWorld();
  const slow = Number(sessionStorage.getItem(SLOW) ?? 0);
  sessionStorage.removeItem(SLOW);
  await Store.destroy(name);
  void sweep(name).catch(() => undefined);
  // The page listens before anything is put in: the years that come in later are news to it.
  const store = await Store.open({ name });
  journal = (sessionStorage.getItem(NEXT) ?? "years") as Journal;
  sessionStorage.removeItem(NEXT);
  const settings: Partial<Settings> = {
    // As this device is: a demo that is opened at night is a night edition.
    theme: (document.documentElement.dataset.theme ?? "system") as Theme,
    lock_after_s: readLock()?.after ?? null,
    place: allowedHere(),
  };
  const written = JSON.parse(sessionStorage.getItem(WRITTEN) ?? "[]") as Written[];
  await world({ kind: "open", name, today: todayHere(), journal, settings, written });
  if (slow > 0) await new Promise((done) => setTimeout(done, slow));
  return store;
}
