// Leaving this device (spec 05). It is not needed to write, so it is not in the first page.
import { Store } from "@feed/local";
import { isDemo, toSignIn } from "./demo";
import { journal, kick } from "./journal";
import { LOCK_KEY, SEEN_KEY } from "./lock";

/**
 * Signs this device out and takes everything of the journal off it: the store with its
 * outbox, the lock's verifier, and what the service worker kept. The caller has already
 * offered to wait for whatever was not sent. It ends where one signs in.
 */
export async function signOutDevice(): Promise<void> {
  if (isDemo()) return toSignIn();
  kick("stop");
  await fetch("/api/v1/auth/signout", { method: "POST" }).catch(() => undefined);
  (await journal()).close();
  await Store.destroy();
  localStorage.removeItem(LOCK_KEY);
  localStorage.removeItem(SEEN_KEY);
  for (const name of await caches.keys()) if (name.startsWith("feed-")) await caches.delete(name);
  await (await navigator.serviceWorker?.getRegistration())?.unregister();
  toSignIn();
}
