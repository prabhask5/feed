// The owner's theme (spec 03): as the system has it, or always day, or always night. It is a
// setting of the journal, and so goes to every device; each device also keeps it in
// localStorage, where a script reads it before the first paint, so that a page opened at
// night is never day for a frame.
export type Theme = "system" | "day" | "night";
export const THEME_KEY = "fd-theme";

/** Runs before the page is painted (in the root layout). A unit test holds it to `applyTheme`. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");if(t==="day"||t==="night")document.documentElement.dataset.theme=t}catch(e){}})()`;

/** Shows the page by a theme now, and keeps it for the next opening. */
export function applyTheme(theme: Theme): void {
  if (theme === "system") {
    delete document.documentElement.dataset.theme;
    localStorage.removeItem(THEME_KEY);
  } else {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }
}
