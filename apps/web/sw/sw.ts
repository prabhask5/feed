// The service worker: keeps the shell of every page, the code, the fonts and the paper on the
// device, so that the app opens with no network at all (spec 16). A new edition waits until
// every window of the old one has closed, or until the owner takes it.
/// <reference lib="webworker" />

const worker = self as unknown as ServiceWorkerGlobalScope;
/** Written in by scripts/build-sw.mjs. */
declare const __BUILD__: string;
declare const __SHELLS__: string[];
declare const __FILES__: string[];

/** The demo on a Home Screen has a worker of its own beside the journal's, and each keeps its own. */
const OF = worker.registration.scope.endsWith("/demo") ? "demo-" : "feed-";
const CACHE = OF + __BUILD__;
/** The list of places (spec 10). The number goes up when `pnpm places` has made a new list. */
const GEO_CACHE = "fd-geo-1";

worker.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(__FILES__);
      // The app and the demo are the same page, which holds nothing: it is fetched from the open one,
      // so that a gate in front of the app that has gone shut does not keep a new edition out.
      await Promise.all(
        __SHELLS__.map(async (path) => {
          // (The page to sign in on is one of its own: whoever signs out with no signal ends there.
          // Under /demo its address is another, since the demo has no sign-in.)
          const response = await fetch(
            path === "/signin" ? "/demo/door" : `/demo${path === "/" ? "" : path}`,
          );
          if (response.ok && !response.redirected) await cache.put(path, response);
        }),
      );
    })(),
  );
});

worker.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // The edition before this one stays: another window may still be of it, and goes on until it
      // is closed or loaded again. (They are named in the order they were made in.)
      const others = (await caches.keys()).filter((name) => name.startsWith(OF) && name !== CACHE);
      for (const name of others.slice(0, -1)) await caches.delete(name);
      // The pages open now are served from here from now on. Without it the page that
      // installed this worker went past it for as long as it was open, and with no network
      // could not fetch the code of a screen it had not opened yet (Settings, on a first launch).
      // It is not waited for: the page that took it is loaded again once this worker is done with
      // taking over.
      void worker.clients.claim();
    })(),
  );
});

// The owner has pressed "Open it" on the slip that says a new edition is ready (spec 16). It takes
// over now, and that page is loaded again.
worker.addEventListener("message", (event) => {
  if ((event.data as { kind?: string } | null)?.kind === "take over") void worker.skipWaiting();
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
      // Every address of the app is one page, and the demo's are the same one.
      const at = url.pathname.replace(/^\/demo(?=\/design\/)/, "");
      const shell = /^\/(design\/.*|setup|signin)$/.test(at) ? at : "/";
      // The list of places is large and changes rarely: it is kept in a cache of its own,
      // which outlives a new build of the app.
      const geo = url.pathname.startsWith("/demo/geo/") ? await caches.open(GEO_CACHE) : undefined;
      // Whether one is signed in is the server's to say, when it can be asked.
      const isDoor = request.mode === "navigate" && shell === "/signin";
      const answer = isDoor ? await fetch(request).catch(() => undefined) : undefined;
      if (answer) return answer;
      const kept =
        (await geo?.match(request)) ??
        (await cache.match(request.mode === "navigate" ? shell : request, {
          ignoreSearch: request.mode === "navigate",
        })) ??
        // What a window of the edition before asks for.
        (request.mode === "navigate" ? undefined : await caches.match(request));
      if (kept) return kept;
      let response: Response;
      try {
        response = await fetch(request);
      } catch {
        // Not kept and no network: an answer that says so, not an error thrown at the page.
        return new Response(null, { status: 504, statusText: "Offline" });
      }
      if (response.ok && geo) void geo.put(request, response.clone());
      return response;
    })(),
  );
});
