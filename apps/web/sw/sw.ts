// The service worker: keeps the shell of every page, the code, the fonts and the paper on the
// device, so that the app opens with no network at all (spec 16). A new edition waits until
// every window of the old one has closed, and is in place the next time the app opens.
/// <reference lib="webworker" />

import { NUDGE_TEXT } from "@feed/shared/nudge";

const worker = self as unknown as ServiceWorkerGlobalScope;
/** Written in by scripts/build-sw.mjs. */
declare const __BUILD__: string;
declare const __SHELLS__: string[];
declare const __FILES__: string[];
declare const __LATER__: string[];

const CACHE = `feed-${__BUILD__}`;
/** The list of places (spec 10). The number goes up when `pnpm places` has made a new list. */
const GEO_CACHE = "fd-geo-1";

worker.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(__FILES__);
      // A page that redirects is not kept: where it leads depends on the server's mode.
      await Promise.all(
        __SHELLS__.map(async (path) => {
          const response = await fetch(path, { credentials: "same-origin" });
          if (response.ok && !response.redirected) await cache.put(path, response);
        }),
      );
    })(),
  );
});

worker.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("feed-") && name !== CACHE) await caches.delete(name);
      }
      // The pages open now are served from here from now on. Without it the page that
      // installed this worker went past it for as long as it was open, and with no network
      // could not fetch the code of a screen it had not opened yet (Settings, on a first
      // launch). Taking them is safe: this edition becomes active only once no page of an
      // older one is open (there is no skipWaiting), so a page open now is of this edition.
      await worker.clients.claim();
      // The rest of the art is fetched once the app is running, never on the way in.
      const cache = await caches.open(CACHE);
      await Promise.allSettled(
        __LATER__.map(async (path) => {
          if (!(await cache.match(path))) await cache.add(path);
        }),
      );
    })(),
  );
});

// The day's nudge (spec 13). A push carries nothing: the words are here, so that no text
// passes through a push service. iOS wants a notification shown for every push.
worker.addEventListener("push", (event) => {
  event.waitUntil(
    worker.registration.showNotification("Feed", {
      body: NUDGE_TEXT,
      tag: "nudge",
      icon: "/icons/icon-192.png",
    }),
  );
});
// A tap opens the composer, with a card from the deck: in the app if it is open, or anew.
worker.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const open = await worker.clients.matchAll({ type: "window", includeUncontrolled: true });
      const [first] = open;
      if (first) {
        await first.focus();
        await first.navigate("/new?card=1").catch(() => undefined);
      } else await worker.clients.openWindow("/new?card=1");
    })(),
  );
});

worker.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Only this app's own pages and files. Data never passes through here: it lives in IndexedDB.
  if (request.method !== "GET" || url.origin !== worker.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // A thought's own address is the journal's page, which opens the thought: one shell for all.
      // And a year to print is one page for every year.
      const shell = /^\/t\/[^/]+$/.test(url.pathname)
        ? "/"
        : /^\/almanac\/\d+\/print$/.test(url.pathname)
          ? "/almanac/print"
          : url.pathname;
      // The list of places is large and changes rarely: it is kept in a cache of its own,
      // which outlives a new build of the app.
      const geo = url.pathname.startsWith("/geo/") ? await caches.open(GEO_CACHE) : undefined;
      const kept =
        (await geo?.match(request)) ??
        (await cache.match(request.mode === "navigate" ? shell : request, {
          ignoreSearch: request.mode === "navigate",
        }));
      if (kept) return kept;
      let response: Response;
      try {
        response = await fetch(request);
      } catch {
        // Not kept and no network: an answer that says so, not an error thrown at the page.
        return new Response(null, { status: 504, statusText: "Offline" });
      }
      // Art asked for before it was fetched in the background is kept as it arrives.
      if (response.ok && url.pathname.startsWith("/art/"))
        void cache.put(request, response.clone());
      if (response.ok && geo) void geo.put(request, response.clone());
      return response;
    })(),
  );
});
