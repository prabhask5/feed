// "When the page is at rest": the work that must not be on the way to the cursor (the feed,
// sync, a fix on where the device is) waits for the page to have loaded. It does not wait
// for ever. A page whose `load` is late or never comes (a resource that hangs; and WebKit
// under Playwright after a navigation from a busy page, ARCHITECTURE.md § Outside programs) starts all the same.

/** How long the page is given to load before what waits for it starts anyway. */
const PATIENCE_MS = 3000;

/** Runs `start` once, when the page has loaded or after `PATIENCE_MS`. Returns how to call it off. */
export function atRest(start: () => void): () => void {
  if (document.readyState === "complete") {
    start();
    return () => {};
  }
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    removeEventListener("load", go);
    clearTimeout(timer);
    start();
  };
  const timer = setTimeout(go, PATIENCE_MS);
  addEventListener("load", go, { once: true });
  return () => {
    done = true;
    removeEventListener("load", go);
    clearTimeout(timer);
  };
}
