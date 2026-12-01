import { useSyncExternalStore } from "react";

const query = "(prefers-color-scheme: dark)";
const subscribe = (changed: () => void) => {
  const media = matchMedia(query);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};

/** Whether the page is on black paper: forced, or else as the system asks. */
export function useNight(forced?: boolean): boolean {
  const system = useSyncExternalStore(
    subscribe,
    () => matchMedia(query).matches,
    () => false,
  );
  return forced ?? system;
}
