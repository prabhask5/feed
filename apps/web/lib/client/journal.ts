// The page's side of the journal: the on-device store, opened once, and the sync worker.
// Screens read and write the store and nothing else; the worker does the talking.
import { Store } from "@feed/local";
import { isDemo, toSignIn } from "./demo";
import { LOCK_KEY, SEEN_KEY } from "./lock";

/** The demo's store: the same app on an invented journal, in step with an invented server. */
const DEMO_STORE = "feed-demo";
/** The name of the store this page reads and writes; nothing for the journal's own. */
export const storeName = (): string | undefined => (isDemo() ? DEMO_STORE : undefined);

/** Where the pages and the worker that syncs say things to each other: the demo's to nobody else. */
export const tabsName = () => (isDemo() ? `${DEMO_STORE}-sync` : "feed-sync");

let opened: Promise<Store> | undefined;
let tabs: BroadcastChannel | undefined;

export function journal(): Promise<Store> {
  return (opened ??= isDemo()
    ? import("@/lib/demo/world").then((demo) => demo.openDemo(DEMO_STORE))
    : Store.open());
}

/** Whether the server could be reached the last time something was asked of it. */
export function onReach(listener: (reached: boolean) => void): () => void {
  const hear = new BroadcastChannel(tabsName());
  hear.addEventListener("message", (event: MessageEvent<{ kind: string; reached?: boolean }>) => {
    if (event.data.kind === "reach") listener(event.data.reached === true);
  });
  return () => hear.close();
}

/** Tells the sync worker there may be something to do. */
export function kick(kind: "wrote" | "visible" | "hidden" | "online" | "offline" = "wrote"): void {
  tabs?.postMessage({ kind });
}

/** Starts this tab's sync worker. Once the page has loaded: it is never on the way to the cursor. */
export function startSync(): () => void {
  tabs = new BroadcastChannel(tabsName());
  // The demo's has a worker already, with its server in it.
  if (isDemo()) return (kick("online"), () => tabs?.close());
  // A worker is not always told whether there is a network when it starts; the page says so.
  let away = !navigator.onLine;
  const begin = () => new Worker("/demo/workers/sync.js", { name: away ? "offline" : "online" });
  let worker = begin();
  // Safari keeps a page that is left, frozen as it was, and its worker with a hold on the store: the
  // next page would wait for it for ever. So it goes with the page, and a page come back to is new.
  addEventListener("pagehide", () => worker.terminate());
  window.addEventListener("pageshow", (event) => event.persisted && location.reload());
  const onVisibility = () => kick(document.visibilityState === "visible" ? "visible" : "hidden");
  const onOnline = () => {
    if (!away) return kick("online");
    // One that began with no network is not told of one either: not while it is still starting, and
    // in some browsers never. Another takes its place.
    away = false;
    worker.terminate();
    worker = begin();
  };
  const onOffline = () => kick("offline");
  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("online", onOnline);
  addEventListener("offline", onOffline);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    removeEventListener("online", onOnline);
    removeEventListener("offline", onOffline);
    worker.terminate();
    tabs?.close();
    tabs = undefined;
  };
}

/**
 * Signs this device out and takes everything of the journal off it: the store with its
 * outbox, the lock's verifier, and what the service worker kept. The caller has already
 * offered to wait for whatever was not sent. It ends where one signs in.
 */
export async function signOutDevice(): Promise<void> {
  if (isDemo()) return toSignIn();
  tabs?.postMessage({ kind: "stop" });
  await fetch("/api/v1/auth/signout", { method: "POST" }).catch(() => undefined);
  (await opened)?.close();
  opened = undefined;
  await Store.destroy();
  localStorage.removeItem(LOCK_KEY);
  localStorage.removeItem(SEEN_KEY);
  for (const name of await caches.keys()) if (name.startsWith("feed-")) await caches.delete(name);
  await (await navigator.serviceWorker?.getRegistration())?.unregister();
  toSignIn();
}
