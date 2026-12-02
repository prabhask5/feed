// The page's side of the journal: the on-device store, opened once, and the sync worker.
// Screens read and write the store and nothing else; the worker does the talking.
import { Store } from "@feed/local";
import { LOCK_KEY, SEEN_KEY } from "./lock";

let opened: Promise<Store> | undefined;
let tabs: BroadcastChannel | undefined;

export function journal(): Promise<Store> {
  return (opened ??= Store.open());
}

/** Tells the sync worker there may be something to do. */
export function kick(kind: "wrote" | "visible" | "hidden" | "online" | "offline" = "wrote"): void {
  tabs?.postMessage({ kind });
}

/** Starts this tab's sync worker. Once the page has loaded: it is never on the way to the cursor. */
export function startSync(): () => void {
  tabs = new BroadcastChannel("feed-sync");
  const worker = new Worker("/workers/sync.js");
  const onVisibility = () => kick(document.visibilityState === "visible" ? "visible" : "hidden");
  const onOnline = () => kick("online");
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
 * offered to wait for whatever was not sent.
 */
export async function signOutDevice(): Promise<void> {
  tabs?.postMessage({ kind: "stop" });
  await fetch("/api/v1/auth/signout", { method: "POST" }).catch(() => undefined);
  (await opened)?.close();
  opened = undefined;
  await Store.destroy();
  localStorage.removeItem(LOCK_KEY);
  localStorage.removeItem(SEEN_KEY);
  for (const name of await caches.keys()) if (name.startsWith("feed-")) await caches.delete(name);
  await (await navigator.serviceWorker?.getRegistration())?.unregister();
}
