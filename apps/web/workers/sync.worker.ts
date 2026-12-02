// The sync worker (spec 06). Every tab starts one; only one of them, the holder of a lock,
// runs the engine, so that there is one sender for one outbox however many tabs are open.
// When the leader's tab closes the lock passes on and another worker takes over.
/// <reference lib="webworker" />
import { type Access, listen, Store, supabaseTransport, Sync } from "@feed/local";

let held: Access | null = null;

/** The owner's session, from this server: the refresh token is in a cookie no script can read. */
async function access(fresh: boolean): Promise<Access | null> {
  if (!fresh && held && held.expiresAt - Date.now() / 1000 > 60) return held;
  const res = await fetch("/api/v1/auth/session", { cache: "no-store" });
  if (res.status === 401) return (held = null);
  if (!res.ok) throw new Error(`The session could not be asked for (HTTP ${res.status}).`);
  const session = (await res.json()) as {
    access_token: string;
    expires_at: number;
    supabase_url: string;
    anon_key: string;
  };
  held = {
    url: session.supabase_url,
    anonKey: session.anon_key,
    token: session.access_token,
    expiresAt: session.expires_at,
  };
  return held;
}

async function lead(): Promise<void> {
  const store = await Store.open();
  // Whether there is a network, as last heard: from this worker's own events, or from a page,
  // which says when it sees the network come and go. (A worker's own `navigator.onLine` is
  // not always kept up: in Firefox under Playwright it stays false after the network is back.)
  let online = navigator.onLine;
  const sync = new Sync(store, supabaseTransport(access), { online: () => online });
  const kick = () => void sync.kick();
  // Any tab that wrote something, came back to the screen or found the network says so here.
  const tabs = new BroadcastChannel("feed-sync");
  let hearing: (() => void) | undefined;
  tabs.addEventListener("message", (event: MessageEvent<{ kind: string }>) => {
    if (event.data.kind === "online") online = true;
    if (event.data.kind === "offline") {
      online = false;
      hearing?.();
      hearing = undefined;
      return;
    }
    if ((event.data.kind === "visible" || event.data.kind === "online") && online)
      hearing ??= listen(access, kick);
    if (event.data.kind === "hidden") {
      // The server is listened to only while the app is on screen.
      hearing?.();
      hearing = undefined;
    }
    if (event.data.kind === "stop") {
      sync.stop();
      hearing?.();
      store.close();
      tabs.close();
      return;
    }
    kick();
  });
  // With no network nothing is tried, and the server is not listened for.
  self.addEventListener("online", () => {
    online = true;
    hearing ??= listen(access, kick);
    kick();
  });
  self.addEventListener("offline", () => {
    online = false;
    hearing?.();
    hearing = undefined;
  });
  if (online) hearing = listen(access, kick);
  kick();
}

// Without the Locks API (browsers older than Feed supports) each tab leads: sending twice is
// harmless, because the server applies an operation once.
if (navigator.locks)
  void navigator.locks.request("feed-sync", () => lead().then(() => new Promise(() => {})));
else void lead();
