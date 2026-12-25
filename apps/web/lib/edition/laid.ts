// Measuring what is on a sheet that is not on show yet: it is put there for as long as that takes,
// which is over before anything is painted.
export function whileLaid<T>(on: Element, measure: () => T): T {
  const sheet = on.closest<HTMLElement>(".view");
  if (!sheet?.hidden) return measure();
  sheet.hidden = false;
  try {
    return measure();
  } finally {
    sheet.hidden = true;
  }
}
