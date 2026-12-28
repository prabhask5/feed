// Leaving this device (spec 05). It is not needed to write, so it is not in the first page.
import { Store } from "@feed/local";
import { isDemo, toSignIn } from "./demo";
import { journal, kick } from "./journal";
import { LEFT_KEY, LOCK_KEY, SEEN_KEY } from "./lock";

/**
 * Tells the server that this device has signed out, if it has not been told yet. Until it has, the
 * device is kept out of the journal by its own word (`LEFT_KEY`), whatever its cookie would open.
 */
export async function tellLeft(): Promise<boolean> {
  if (!localStorage.getItem(LEFT_KEY)) return true;
  const answer = await fetch("/api/v1/auth/signout", {
    method: "POST",
    signal: AbortSignal.timeout(5000),
  }).catch(() => undefined);
  if (!answer?.ok) return false;
  localStorage.removeItem(LEFT_KEY);
  return true;
}

/**
 * Signs this device out and takes everything of the journal off it: the store with its
 * outbox, the lock's verifier, and what the service worker kept. It is done at once, with a signal
 * or without; the server is told when it can be. The caller has already offered to wait for
 * whatever was not sent. It ends where one signs in.
 */
export async function signOutDevice(): Promise<void> {
  if (isDemo()) return toSignIn();
  kick("stop");
  localStorage.setItem(LEFT_KEY, "1");
  (await journal()).close();
  await Store.destroy();
  localStorage.removeItem(LOCK_KEY);
  localStorage.removeItem(SEEN_KEY);
  // (With no signal the page to sign in on is one of those the worker keeps. There is nothing of the
  // journal in them.)
  const isTold = await tellLeft();
  if (isTold) {
    for (const name of await caches.keys()) if (name.startsWith("feed-")) await caches.delete(name);
    await (await navigator.serviceWorker?.getRegistration())?.unregister();
  }
  location.assign(`/signin${isTold ? "" : "?left"}`);
}
