// The on-screen keyboard (spec 16). A phone lays its keyboard over the page and moves the page
// about behind it; the stage is made as tall as what is left, so that the button stays in reach.

const html = () => document.documentElement;

/**
 * Takes the cursor out of its field as another page is turned to. The keyboard needs a moment to go,
 * and the next page is not to be measured by what it still covers: the stage has its height back now.
 * (Not whenever a field is left: a key would move away from under the finger that presses it.)
 */
export function putAway(): void {
  (document.activeElement as HTMLElement | null)?.blur();
  window.visualViewport?.dispatchEvent(new Event("resize"));
  delete html().dataset.rides;
}

/** How long a phone's keyboard takes to come and to go (`rides` in edition.css). */
const RIDE_MS = 375;

/**
 * Keeps `stage` as tall as what can be seen of it, and there, while a keyboard is up. What stands at the
 * foot rides on the keyboard: up before the page is laid out anew, and down after it.
 */
export function minds(stage: HTMLElement): () => void {
  const seen = window.visualViewport;
  if (!seen) return () => {};
  let landing: ReturnType<typeof setTimeout>;
  const ride = (way: string, far: number, then?: () => void) => {
    clearTimeout(landing);
    const { dataset, style } = html();
    style.setProperty("--rise", `${far}px`);
    dataset.rides = way;
    landing = setTimeout(() => {
      delete dataset.rides;
      then?.();
    }, RIDE_MS);
  };
  const fit = () => {
    const { dataset, clientHeight } = html();
    // A page that has been zoomed into is not a page with a keyboard over it.
    // Nor is one with no cursor in it.
    const isUp =
      seen.scale <= 1.01 &&
      !!document.activeElement?.matches("input,textarea") &&
      clientHeight - seen.height > 100;
    const isLaid = "keyboard" in dataset;
    if (isUp) {
      scrollTo(0, 0);
      // On a Home Screen iOS brings the field to the middle of what is left, and nothing moves that
      // back: the stage goes to where the phone looks.
      stage.style.translate = `0 ${seen.pageTop}px`;
      if (dataset.rides === "up") return;
      if (!isLaid && stage.querySelector(":scope > :is(.write-sheet, .story-sheet):not([hidden])"))
        return ride("up", stage.offsetHeight - seen.height, () => {
          dataset.keyboard = "";
          fit();
        });
      dataset.keyboard = "";
      stage.style.height = `${seen.height}px`;
      // The field that is written in is not left behind it.
      if (document.activeElement?.matches("[data-scroll] input"))
        document.activeElement.scrollIntoView({ block: "center" });
    } else {
      const was = stage.offsetHeight;
      stage.style.height = stage.style.translate = "";
      delete dataset.keyboard;
      if (isLaid) ride("down", stage.offsetHeight - was);
      else if (dataset.rides === "up") {
        clearTimeout(landing);
        delete dataset.rides;
      }
      // Safari moves the page to a field that gets the cursor also with no keyboard, and leaves it
      // there: a few points up, with its head in the soft edge under the clock.
      if (seen.scale <= 1.01 && (scrollY || seen.offsetTop)) scrollTo(0, 0);
    }
  };
  const gone = new AbortController();
  for (const name of ["resize", "scroll"]) seen.addEventListener(name, fit, gone);
  window.addEventListener("scroll", fit, gone);
  // The keyboard may have been there before this was: the page has a cursor before it has its script.
  // (Not for a key that gets the cursor: it would move away from under the finger.)
  const isField = ({ target }: Event) => (target as Element).matches("input,textarea") && fit();
  window.addEventListener("focusin", isField, gone);
  fit();
  return () => gone.abort();
}
