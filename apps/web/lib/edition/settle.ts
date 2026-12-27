// Something on a page changes, and what stays on it goes to its new place instead of jumping there.
import { flushSync } from "react-dom";
import { resettle } from "@feed/press";

/** `change` sets the state. On a sheet that is not looked at, it is only done. */
export function settle(sheet: "page" | "story", change: () => void): void {
  const body = document.querySelector<HTMLElement>(
    `.stage > [data-view="${sheet}"]:not([hidden]) [data-body]`,
  );
  const apply = () => flushSync(change);
  // (Not from inside an effect: it is laid out on the spot.)
  queueMicrotask(() => {
    if (body?.isConnected) void resettle(body, apply);
    else apply();
  });
}
