// The service worker (spec 16): registered once the page is at rest. A new edition of the app
// waits until the owner takes it, or until Feed is next opened; it never comes in by itself.

import { isDemo, kept } from "@/lib/client/demo";

/**
 * Once the worker in charge has done what it does on taking over. A page that is loaded again while
 * it is still at that waits for it, and in WebKit now and then did not come back; so it is waited
 * for here, where what is on the page goes on working, and not for long.
 */
function whenReady(then: () => void): void {
  const worker = navigator.serviceWorker.controller;
  const go = () => {
    clearTimeout(late);
    worker?.removeEventListener("statechange", look);
    then();
  };
  const look = () => worker?.state === "activated" && go();
  const late = setTimeout(go, 3000);
  worker?.addEventListener("statechange", look);
  look();
}

/** Calls back when a new edition is ready, with the way to take it. */
export function newEditions(ready: (take: () => void) => void): () => void {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return () => {};
  let wanted = true;
  let taken = false;
  const onTaken = () => {
    if (!wanted) return;
    // The first edition of all is in charge from now on. It is the page's own, and the next is not.
    if (!had) {
      had = true;
      return;
    }
    // Taken in another window: this one goes on as it is, and says so as that one did. The worker
    // keeps the code it is made of.
    if (taken) whenReady(() => location.reload());
    else ready(() => location.reload());
  };
  let had = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener("controllerchange", onTaken);
  const register = async () => {
    // With no network there is nothing to fetch the worker from; the next launch will.
    if (!navigator.onLine) return;
    const scope = isDemo() ? "/demo" : "/";
    // (The demo's pages have been the app's own worker's until they have one: that is not theirs.)
    const own = await navigator.serviceWorker.getRegistration();
    if (own?.scope !== new URL(scope, location.origin).href) had = false;
    const registration = await navigator.serviceWorker.register("/demo/sw.js", { scope });
    const look = () => {
      const { waiting, active } = registration;
      // A worker that waits while another is in charge is the next edition. (Of the same pages: the
      // first of the demo's comes while the app's own is still in charge of them, and is no news.)
      if (wanted && waiting && active && navigator.serviceWorker.controller)
        ready(() => {
          taken = true;
          waiting.postMessage({ kind: "take over" });
        });
    };
    look();
    registration.addEventListener("updatefound", () =>
      registration.installing?.addEventListener("statechange", look),
    );
    // An app that is never closed asks for itself, each time it comes back to the screen.
    document.addEventListener("visibilitychange", () => {
      if (wanted && document.visibilityState === "visible" && navigator.onLine)
        void registration.update().catch(() => undefined);
    });
  };
  const timer = setTimeout(() => void register().catch(() => undefined), 1500);
  return () => {
    wanted = false;
    clearTimeout(timer);
    navigator.serviceWorker.removeEventListener("controllerchange", onTaken);
  };
}

const HINT = "fd-install-hint";
/** Whether to say, once, how Feed is kept on the Home Screen: in Safari on an iPhone or an iPad. */
export function wantsHomeScreen(): boolean {
  const iOS =
    /iPhone|iPad|iPod/.test(navigator.userAgent) && !/CriOS|FxiOS/.test(navigator.userAgent);
  const installed = (navigator as { standalone?: boolean }).standalone === true;
  if (!iOS || installed) return false;
  try {
    if (kept().getItem(HINT)) return false;
    kept().setItem(HINT, "1");
    return true;
  } catch {
    // Storage that cannot be read: say nothing rather than say it every time.
    return false;
  }
}
