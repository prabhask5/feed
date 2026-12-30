// The page's side of the journal: the on-device store, opened once, and the sync worker.
// Screens read and write the store and nothing else; the worker does the talking.
import { Store } from "@feed/local";
import { isDemo } from "./demo";

/**
 * The demo's store: the same app on an invented journal, in step with an invented server. That server is
 * this tab's own, and so is the store: another tab's would tell it of things it knows nothing of.
 */
const demoStore = () =>
  `feed-demo-${(sessionStorage["fd-demo-tab"] ??= Math.random().toString(36).slice(2))}`;
/** The name of the store this page reads and writes; nothing for the journal's own. */
export const storeName = (): string | undefined => (isDemo() ? demoStore() : undefined);

/** Where the pages and the worker that syncs say things to each other: the demo's to nobody else. */
export const tabsName = () => `${storeName() ?? "feed"}-sync`;

let opened: Promise<Store> | undefined;
let tabs: BroadcastChannel | undefined;

export function journal(): Promise<Store> {
  return (opened ??= isDemo()
    ? import("@/lib/demo/world").then((demo) => demo.openDemo(demoStore()))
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
export function kick(
  kind: "wrote" | "visible" | "hidden" | "online" | "offline" | "stop" = "wrote",
): void {
  tabs?.postMessage({ kind });
}

/** Starts this tab's sync worker. Once the page has loaded: it is never on the way to the cursor. */
export function startSync(): () => void {
  tabs = new BroadcastChannel(tabsName());
  // Another tab went out of sight, and the worker listens no longer: this one is looked at.
  tabs.onmessage = ({ data }) =>
    data.kind === "hidden" && document.visibilityState === "visible" && kick("visible");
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
