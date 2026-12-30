// Where one can be in The Edition, and the address of each (spec 23). Every address is served
// the same page, which reads it on the device: the server is never told which day or story.

import { base } from "@/lib/client/demo";

/** The pages behind the settings. */
const SETTINGS_PAGES = [
  "devices",
  "api-tokens",
  "connection",
  "write-from-anywhere",
  "bring-in-and-take-out",
  "thrown-away",
  "places",
  "passcode",
  "new-passcode",
  "about",
] as const;
export type SettingsPage = (typeof SETTINGS_PAGES)[number];

export type Place =
  | { view: "write" }
  /** No day: today's. */
  | { view: "paper"; day?: string }
  | { view: "story"; id: string }
  | { view: "papers" }
  | { view: "back"; year?: number }
  | { view: "settings"; page?: SettingsPage }
  /** Nowhere. */
  | { view: "lost"; at: string };

export function addressOf(place: Place): string {
  if (place.view === "lost") return place.at;
  const path =
    place.view === "write"
      ? ""
      : place.view === "paper"
        ? `/paper${place.day ? `/${place.day}` : ""}`
        : place.view === "story"
          ? `/t/${place.id}`
          : place.view === "papers"
            ? "/papers"
            : place.view === "back"
              ? `/back${place.year ? `/${place.year}` : ""}`
              : `/settings${place.page ? `/${place.page}` : ""}`;
  return base() + path || "/";
}

/** The place an address is of. */
export function placeAt(pathname: string): Place {
  const [view = "", rest, ...more] = pathname
    .replace(/^\/demo(?=\/|$)/, "")
    .replace(/\/$/, "")
    .split("/")
    .slice(1);
  const is = (shape: RegExp) => rest !== undefined && shape.test(rest) && more.length === 0;
  if (rest === undefined) {
    // (Handed words, `/new`, setting up and signing in are the blank page's, in the demo.)
    if (["", "new", "setup", "signin"].includes(view)) return { view: "write" };
    if (view === "paper" || view === "papers" || view === "back" || view === "settings")
      return { view };
  }
  // (A day there is: the 31st of February would be another one.)
  if (view === "paper" && is(/^\d{4}-\d\d-\d\d$/)) {
    const at = Date.parse(rest as string);
    if (at && new Date(at).toISOString().startsWith(rest as string)) return { view, day: rest };
  }
  if (view === "t" && is(/^[0-9a-f-]{36}$/)) return { view: "story", id: rest as string };
  if (view === "back" && is(/^\d{4}$/)) return { view, year: Number(rest) };
  if (view === "settings" && more.length === 0) {
    const page = SETTINGS_PAGES.find((each) => each === rest);
    if (page) return { view, page };
  }
  return { view: "lost", at: pathname };
}

export const samePlace = (a: Place, b: Place): boolean => JSON.stringify(a) === JSON.stringify(b);
