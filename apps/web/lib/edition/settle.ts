// Something on a page changes, and what stays on it goes to its new place instead of jumping there.
import { flushSync } from "react-dom";
import { resettle } from "@feed/press";

/** `change` sets the state. `on` is the sheet, or what holds the things that make room. On a sheet that is not looked at, it is only done. */
export function settle(on: "page" | "story" | HTMLElement, change: () => void): void {
  const body =
    typeof on === "string"
      ? document.querySelector<HTMLElement>(
          `.stage > [data-view="${on}"]:not([hidden]) [data-body]`,
        )
      : on;
  const apply = () => flushSync(change);
  // (Not from inside an effect: it is laid out on the spot.)
  queueMicrotask(() => {
    if (body?.isConnected) void resettle(body, apply);
    else apply();
  });
}
