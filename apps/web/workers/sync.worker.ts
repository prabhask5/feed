// The sync worker (spec 06). Every tab starts one; only one of them, the holder of a lock,
// runs the engine, so that there is one sender for one outbox however many tabs are open.
// When the leader's tab closes the lock passes on and another worker takes over.
/// <reference lib="webworker" />
import { type Access, listen, mortal, Store, supabaseTransport, Sync, Wire } from "@feed/local";

let held: Access | null = null;
/** What every request of this worker goes through, so that each of them ends. */
const wire = new Wire();
const net = mortal(wire.counted(fetch));

/** The owner's session, from this server: the refresh token is in a cookie no script can read. */
async function access(fresh: boolean): Promise<Access | null> {
  if (!fresh && held && held.expiresAt - Date.now() / 1000 > 60) return held;
  const res = await net.fetch("/api/v1/auth/session", { cache: "no-store" });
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

/** How long a page's word that there is no network stands against what the worker sees itself. */
const DOUBT_MS = 3000;
/** A phone that is put down for a moment does not have to be found again. */
const OUT_OF_SIGHT_MS = 30_000;

async function lead(): Promise<void> {
  const store = await Store.open();
  // Whether there is a network. The worker's own `navigator.onLine` is believed when it says
  // yes, and at once when it says no: nothing is sent into a network that has just gone. But
  // it is not always kept up (in Firefox under Playwright it stays "no" after the network
  // is back), so a page's word that the network has returned is believed too, when the page
  // said so after this worker last saw the network for itself. A page's word that it has
  // gone is believed until a page, or the worker, sees it again; and for a few seconds only if
  // the worker sees one all the while: a page is not always told that it is back (in Firefox under
  // Playwright, one that was loaded without it is not), and nothing would ever be sent.
  // What the page knew when it made this worker is its name.
  let [pageOnlineAt, pageOfflineAt] = [
    self.name === "online" ? Date.now() : 0,
    self.name === "offline" ? Date.now() : 0,
  ];
  let shown = true;
  /** Out of sight the server is listened to for a little longer: whoever is back by then missed nothing. */
  let leaving: ReturnType<typeof setTimeout> | undefined;
  let seenAt = navigator.onLine ? Date.now() : 0;
  const look = () => {
    if (navigator.onLine) seenAt = Date.now();
  };
  const isOnline = () => {
    look();
    if (pageOfflineAt > Date.now() - DOUBT_MS) return false;
    return navigator.onLine || pageOnlineAt > seenAt;
  };
  // Any tab that wrote something, came back to the screen or found the network says so here.
  const tabs = new BroadcastChannel("feed-sync");
  const sync = new Sync(store, wire.over(supabaseTransport(access, net.fetch)), {
    breath: 300,
    online: isOnline,
    onReach: (reached) => {
      tabs.postMessage({ kind: "reach", reached });
      if (reached && shown) hearing ??= hear();
    },
  });
  const kick = () => void sync.kick();
  const hear = () => listen(access, kick, WebSocket, wire.heard);
  let hearing: (() => void) | undefined;
  tabs.addEventListener("message", (event: MessageEvent<{ kind: string }>) => {
    // Settings → Connection looks at the wire: nothing has happened.
    if (event.data.kind === "look") return tabs.postMessage({ kind: "wire", wire: wire.look() });
    if (event.data.kind === "online") {
      // (If the worker sees the network too, its own sight is as new as this word, and is what counts.)
      [pageOnlineAt, pageOfflineAt] = [Date.now(), 0];
      look();
    }
    if (event.data.kind === "offline") {
      pageOfflineAt = Date.now();
      net.cut();
      hearing?.();
      hearing = undefined;
      return;
    }
    if (event.data.kind === "visible") {
      shown = true;
      clearTimeout(leaving);
    }
    if ((event.data.kind === "visible" || event.data.kind === "online") && isOnline())
      hearing ??= hear();
    if (event.data.kind === "hidden") {
      shown = false;
      clearTimeout(leaving);
      leaving = setTimeout(() => {
        hearing?.();
        hearing = undefined;
      }, OUT_OF_SIGHT_MS);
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
    pageOfflineAt = 0;
    hearing ??= hear();
    kick();
  });
  self.addEventListener("offline", () => {
    net.cut();
    hearing?.();
    hearing = undefined;
  });
  setInterval(() => {
    look();
    if (!pageOfflineAt || !isOnline()) return;
    // Nobody has said that the network is back, and it looks as if it is. Whether it is, an answer
    // says; until there is one the server is not listened for.
    pageOfflineAt = 0;
    kick();
  }, 1000);
  if (isOnline()) hearing = hear();
  kick();
}

// Without the Locks API (browsers older than Feed supports) each tab leads: sending twice is
// harmless, because the server applies an operation once.
if (navigator.locks)
  void navigator.locks.request("feed-sync", () => lead().then(() => new Promise(() => {})));
else void lead();
