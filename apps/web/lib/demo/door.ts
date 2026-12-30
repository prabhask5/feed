// The way into demo mode and out of it (spec 18).
import { isDemo } from "@/lib/client/demo";
import { LOCK_KEY, SEEN_KEY } from "@/lib/client/lock";
import { leaveFrom } from "@/lib/edition/arrive";
import { DEMO_COOKIE } from "@/lib/server/cookies";

const KEY = "fd-demo";
/** Which journey plays, and where it is, from one page to the next. */
export const JOURNEY = "fd-demo-journey";
/** What stands on the sheet that lies over a page while a journey is opened under it. */
const CARD = "fd-demo-card";

/** Lays a sheet with a journey's name over the page. It lies on the next page from its first paint. */
export function showCard(title: string, about: string): void {
  const { dataset, style } = document.documentElement;
  const card = [JSON.stringify(title), JSON.stringify(about).replace(/\\n/g, "\\a ")];
  sessionStorage.setItem(CARD, JSON.stringify(card));
  card.forEach((words, i) => style.setProperty(`--card-${i}`, words));
  dataset.card = "comes";
}
export function hideCard(): void {
  sessionStorage.removeItem(CARD);
  const { dataset } = document.documentElement;
  if (dataset.card !== undefined) dataset.card = "goes";
}

/** The bar of a journey as it looks, for the page after this one. */
const BAR = "fd-demo-bar";
/** (Not an element that a page of the app has: React passes over it when it takes the page over.) */
export const KEPT_BAR = "fd-bar";
/** Keeps the bar as it is, so that it is on the next page from its first paint, and never blinks. */
export function keepBar(): void {
  const bar = document.querySelector(".demo-bar");
  if (!bar) return sessionStorage.removeItem(BAR);
  let looks = "";
  for (const sheet of document.styleSheets)
    for (const rule of sheet.cssRules)
      if (rule.cssText.includes(".demo-bar")) looks += rule.cssText;
  sessionStorage.setItem(BAR, `<style>${looks}</style>${bar.outerHTML}`);
}

/**
 * Runs before anything else of the page. Whoever opens `/demo` has demo mode on, in that tab and
 * until it is closed or left: every other address of the app leads to the same one of the demo (also
 * by way of the sign-in, where the server sends whoever is not signed in). Feed
 * opened anew is always the journal, so that a thought is never printed into the demo by mistake.
 *
 * It also says what a Home Screen would keep, and a tab is called: the journal and the demo are the
 * same page, and are two apps.
 *
 * It begins in the owner's day or night. From then on it has its own, and a page of it that is the
 * system's is not what the journal's is.
 *
 * While a journey plays, what is over the page is there from its first paint as well: the bar, and
 * the sheet with a name if there is one. And a field that is given the cursor brings no keyboard
 * up: an iPhone's own would come over the sheet, and over the one that a journey shows. Under the
 * sheet it does not get the cursor at all, which Safari draws over everything.
 *
 * From here on nothing of the page can ask the owner's server for anything, whatever is wrong with
 * the rest: what is not a file of the app is answered by the demo's own server, when that is there.
 */
export const DEMO_SCRIPT = `(function(){try{var d=document.documentElement,l=location,p=l.pathname,s=sessionStorage,m=s.getItem("${KEY}"),w=/^\\/demo(\\/|$)/.test(p),h=document.head,n=document.createElement("link"),a=document.createElement("meta");n.rel="manifest";n.href=w?"/demo/demo.webmanifest":"/demo/feed.webmanifest";a.name="apple-mobile-web-app-title";a.content=w?"Feed demo":"Feed";h.append(n,a);if(w)document.title="Feed demo";if(!w){if(m){var q=p==="/signin"&&new URLSearchParams(l.search).get("next");d.dataset.arriving="";l.replace("/demo"+(q||(p==="/"?"":p)+l.search))}return}var b=m;if(/(^|; )${DEMO_COOKIE}=/.test(document.cookie))m="only";s.setItem("${KEY}",d.dataset.demo=m=m||"on");var t=s.getItem("fd-theme");if(t)d.dataset.theme=t;else if(b)delete d.dataset.theme;else if(d.dataset.theme)s.setItem("fd-theme",d.dataset.theme);var c=JSON.parse(s.getItem("${CARD}")||"null");if(c){c.forEach(function(w,i){d.style.setProperty("--card-"+i,w)});d.dataset.card=""}var g=s.getItem("${BAR}");if(g&&s.getItem("${JOURNEY}")){var k=document.createElement("${KEPT_BAR}");k.innerHTML=g;document.body.append(k)}document.addEventListener("focusin",function(e){if(/^(INPUT|TEXTAREA)$/.test(e.target.tagName)&&s.getItem("${JOURNEY}")){e.target.inputMode="none";if(/^(comes)?$/.test(d.dataset.card))e.target.blur()}},true);var f=window.fetch,go,r=new Promise(function(y){go=y});window.__demo=go;window.fetch=function(a,b){var u=new URL(a.url||a,l.href);if(u.origin===l.origin&&u.pathname.slice(0,5)!=="/api/")return f.call(window,a,b);return r.then(function(e){return e(u,b)})}}catch(e){}})()`;

/** Forgets what the demo kept in this tab. */
function forget(): void {
  for (const key of Object.keys(sessionStorage))
    if (key.startsWith("fd-")) sessionStorage.removeItem(key);
}

/** The demo's sign is asked for: it opens out of its dot. */
export const SIGN = "fd-demo-sign";
export function enterDemo(): void {
  // In the demo already, the same key shows what there is of it, and the way out.
  if (isDemo()) return void dispatchEvent(new Event(SIGN));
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
