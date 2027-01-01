/** Frames can be long in coming. So long after the first one the page is there all the same. */
const MOST_MS = 400;
/**
 * The first moment of an app from an iPhone's Home Screen. iOS shows the launch picture, and takes it
 * away without waiting until the page is shown: what was not painted by then was a black screen between
 * the picture and the app, or a white one. So the page is the picture's own ground for its first frames,
 * and comes up out of it (`data-comes`). With a theme of its own, always day or always night, it is that
 * one's ground. With reduced motion the page is simply there.
 * (It is in no journey of the demo: a page cannot start the app from its icon. upright.spec.ts watches it.)
 *
 * Safari holds back what it paints until a page counts as having something in it, which takes 200
 * letters, and only then takes the picture away. `FIRST` is those letters, in no colour, there with the
 * page's first bytes: the ground is on the screen before the picture goes, and not a white one for a moment.
 *
 * Only the first page of a start has a picture before it. On one that follows, the letters did harm: painted
 * that early, soon after another page, WebKit (Playwright 1.66.1's) never says that the page has loaded.
 */
export const LAUNCH_SCRIPT = `(function(){try{var d=document,h=d.documentElement,n=0;if(navigator.standalone!==true||d.visibilityState!=="visible"||sessionStorage.getItem("fd-launched"))return;sessionStorage.setItem("fd-launched","1");h.dataset.comes="";var comes=function(){if(h.dataset.comes!=="")return;if(matchMedia("(prefers-reduced-motion: reduce)").matches){delete h.dataset.comes;return}h.dataset.comes="on";d.body.animate([{opacity:0},{opacity:1}],{duration:160,easing:"ease-out"}).onfinish=function(){delete h.dataset.comes}},next=function(){if(++n===1)setTimeout(comes,${MOST_MS});if(n<4)requestAnimationFrame(next);else comes()};requestAnimationFrame(next)}catch(e){}})()`;

/** What makes a page of nothing but its ground a page to Safari (`LAUNCH_SCRIPT`). */
export const FIRST = ".".repeat(260);
/** They count from the first bytes on, before the styles are there, and are then one word: small, or it is wider than a phone. */
export const FIRST_STYLE = {
  position: "fixed",
  top: 0,
  left: 0,
  fontSize: 1,
  color: "transparent",
  pointerEvents: "none",
} as const;
