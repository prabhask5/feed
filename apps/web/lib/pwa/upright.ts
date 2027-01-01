/** A phone on its side: wider than any phone held upright, and lower than any tablet. (As in edition.css.) */
export const ON_ITS_SIDE =
  "(orientation: landscape) and (min-width: 540px) and (max-height: 500px) and (pointer: coarse)";
/**
 * While the page says "Turn your phone upright", nothing under it can be written in or pressed, by a
 * keyboard either. The one on the screen goes, which would lie over the words. (WebKit leaves the cursor in a
 * field that becomes inert, so it is taken out.)
 */
export const UPRIGHT_SCRIPT = `(function(){try{var q=matchMedia("${ON_ITS_SIDE}"),turned=function(){if(q.matches&&document.activeElement)document.activeElement.blur();document.body.inert=q.matches};q.addEventListener("change",turned);if(q.matches)turned()}catch(e){}})()`;
