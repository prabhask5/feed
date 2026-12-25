// The way into demo mode and out of it (spec 18).
import { LOCK_KEY, SEEN_KEY } from "@/lib/client/lock";
import { leaveFrom } from "@/lib/edition/arrive";
import { DEMO_COOKIE } from "@/lib/server/cookies";

const KEY = "fd-demo";

/**
 * Runs before anything else of the page. Whoever opens `/demo` has demo mode on, in that tab and
 * until it is closed or left: every other address of the app leads to the same one of the demo (also
 * by way of the sign-in, where the server sends whoever is not signed in). Feed
 * opened anew is always the journal, so that a thought is never printed into the demo by mistake.
 *
 * It also says what a Home Screen would keep: the journal and the demo are the same page, and are
 * two apps.
 *
 * From here on nothing of the page can ask the owner's server for anything, whatever is wrong with
 * the rest: what is not a file of the app is answered by the demo's own server, when that is there.
 */
export const DEMO_SCRIPT = `(function(){try{var d=document.documentElement,l=location,p=l.pathname,s=sessionStorage,m=s.getItem("${KEY}"),w=/^\\/demo(\\/|$)/.test(p),h=document.head,n=document.createElement("link"),a=document.createElement("meta");n.rel="manifest";n.href=w?"/demo/demo.webmanifest":"/demo/feed.webmanifest";a.name="apple-mobile-web-app-title";a.content=w?"Feed demo":"Feed";h.append(n,a);if(!w){if(m){var q=p==="/signin"&&new URLSearchParams(l.search).get("next");d.dataset.arriving="";l.replace("/demo"+(q||(p==="/"?"":p)+l.search))}return}if(/(^|; )${DEMO_COOKIE}=/.test(document.cookie))m="only";s.setItem("${KEY}",d.dataset.demo=m=m||"on");var t=s.getItem("fd-theme");if(t)d.dataset.theme=t;var f=window.fetch,go,r=new Promise(function(y){go=y});window.__demo=go;window.fetch=function(a,b){var u=new URL(a.url||a,l.href);if(u.origin===l.origin&&u.pathname.slice(0,5)!=="/api/")return f.call(window,a,b);return r.then(function(e){return e(u,b)})}}catch(e){}})()`;

/** Forgets what the demo kept in this tab. */
function forget(): void {
  for (const key of Object.keys(sessionStorage))
    if (key.startsWith("fd-")) sessionStorage.removeItem(key);
}

export function enterDemo(): void {
  forget();
  leaveFrom("fresh");
  // A page of its own on purpose: nothing of the journal is in it.
  location.assign("/demo");
}

export function exitDemo(): void {
  forget();
  const lock = JSON.parse(localStorage.getItem(LOCK_KEY) ?? "null") as { after?: unknown } | null;
  // Whoever it was shown to has the device in their hand: a lock that is on asks at once.
  if (lock && lock.after !== null) localStorage.removeItem(SEEN_KEY);
  else leaveFrom("fresh");
  location.assign("/");
}
