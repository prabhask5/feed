// The owner's theme (spec 05): as the system has it, or always day, or always night. It is a
// setting of the journal, and so goes to every device; each device also keeps it in
// localStorage, where a script reads it before the first paint, so that a page opened at
// night is never day for a frame.
import { kept } from "./demo";

export type Theme = "system" | "day" | "night";
export const THEME_KEY = "fd-theme";

/**
 * Runs before the page is painted (in the root layout). A unit test holds it to `applyTheme`. It also
 * says that this is an app on an iPhone's Home Screen: only Safari knows `standalone`, and a page
 * that it opened without a manifest is not in `display-mode: standalone` for it.
 */
export const THEME_SCRIPT = `(function(){try{var d=document.documentElement.dataset;if(navigator.standalone)d.home="";var t=localStorage.getItem("${THEME_KEY}");if(t==="day"||t==="night")d.theme=t}catch(e){}})()`;

/** Shows the page by a theme now, and keeps it for the next opening. */
export function applyTheme(theme: Theme): void {
  if (theme === "system") {
    delete document.documentElement.dataset.theme;
    kept().removeItem(THEME_KEY);
  } else {
    document.documentElement.dataset.theme = theme;
    kept().setItem(THEME_KEY, theme);
  }
}
