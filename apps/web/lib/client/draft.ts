// The room a draft needs (spec 08). A thought begun and not stamped is kept in the device's
// store and put back in the composer at the next launch; the composer grows with its text,
// and a composer that grew after the page was painted would push the whole feed down. So the
// height the draft took is kept where it can be read at once, and the room is made before
// the first paint.

const DRAFT_HEIGHT_KEY = "fd-draft-height";

/** Runs before the page is painted: gives the composer the height its draft had. */
export const DRAFT_SCRIPT = `(function(){try{var h=Number(localStorage.getItem("${DRAFT_HEIGHT_KEY}"));if(h>0)document.documentElement.style.setProperty("--draft-height",h+"px")}catch(e){}})()`;

/** Notes the height of the draft, or that there is none. */
export function noteDraftHeight(text: string, height: number): void {
  try {
    if (text && height > 0) localStorage.setItem(DRAFT_HEIGHT_KEY, String(Math.round(height)));
    else localStorage.removeItem(DRAFT_HEIGHT_KEY);
  } catch {
    // Storage that cannot be written: the draft is still kept, and may move the page once.
  }
}

/** The room was for the draft as it was; once the owner writes, the field is as tall as its text. */
export function releaseDraftRoom(): void {
  document.documentElement.style.removeProperty("--draft-height");
}
