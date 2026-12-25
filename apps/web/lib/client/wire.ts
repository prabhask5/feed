// Looking at the wire (spec 24): the worker that syncs is asked how it is, once a second, for as long
// as somebody looks. Whichever tab's worker is the one that syncs answers.
import type { WireState } from "@feed/local";
import { tabsName } from "./journal";

const EVERY_MS = 1000;

export function watchWire(tell: (wire: WireState) => void): () => void {
  const tabs = new BroadcastChannel(tabsName());
  tabs.addEventListener("message", (event: MessageEvent<{ kind: string; wire?: WireState }>) => {
    if (event.data.kind === "wire" && event.data.wire) tell(event.data.wire);
  });
  const ask = () => {
    if (document.visibilityState === "visible") tabs.postMessage({ kind: "look" });
  };
  ask();
  const asking = setInterval(ask, EVERY_MS);
  return () => {
    clearInterval(asking);
    tabs.close();
  };
}
