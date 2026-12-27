// From one document to another (spec 23): signing in and setting up are pages of their own, and
// the first page of the app opens out of where they ended.
import type { Place } from "@feed/press";

const KEY = "fd-arrive";

/** Says where the next page is to open from: out of something, or as a fresh sheet from below. */
export function leaveFrom(target: Element | "fresh"): void {
  const from =
    target === "fresh"
      ? target
      : (({ x, y, width, height }) => ({ x, y, width, height }))(target.getBoundingClientRect());
  try {
    sessionStorage.setItem(KEY, JSON.stringify(from));
  } catch {
    // Then the next page is simply there.
  }
}

/** Where this page opens from, once. */
export function arrivedFrom(): Place | "fresh" | undefined {
  try {
    const place = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Place | "fresh" | null;
    sessionStorage.removeItem(KEY);
    return place ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Runs before the page is painted: a page that opens out of another is not seen before it does, and
 * where the address is of something else than the blank page, that is not seen on the way. Whatever
 * goes wrong, it is not hidden for more than three seconds.
 */
export const ARRIVE_SCRIPT = `(function(){try{if(sessionStorage.getItem("${KEY}")||!/^\\/(demo\\/?)?(new)?\\/?$/.test(location.pathname)){var d=document.documentElement.dataset;d.arriving="";setTimeout(function(){delete d.arriving},3000)}}catch(e){}})()`;
