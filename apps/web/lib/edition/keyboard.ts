// The on-screen keyboard (spec 16). A phone lays its keyboard over the page and moves the page
// about behind it; the stage is made as tall as what is left, so that the button stays in reach.

/** Keeps `stage` as tall as what can be seen of it while a keyboard is up. */
export function minds(stage: HTMLElement): () => void {
  const seen = window.visualViewport;
  if (!seen) return () => {};
  const fit = () => {
    // A page that has been zoomed into is not a page with a keyboard over it.
    const covered = seen.scale > 1.01 ? 0 : document.documentElement.clientHeight - seen.height;
    if (covered > 100) {
      stage.style.height = `${seen.height}px`;
      document.documentElement.dataset.keyboard = "";
      scrollTo(0, 0);
    } else {
      stage.style.height = "";
      delete document.documentElement.dataset.keyboard;
    }
  };
  seen.addEventListener("resize", fit);
  seen.addEventListener("scroll", fit);
  return () => {
    seen.removeEventListener("resize", fit);
    seen.removeEventListener("scroll", fit);
  };
}
