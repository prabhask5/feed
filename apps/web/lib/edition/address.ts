// Where one can be in The Edition, and the address of each (spec 23). Every address is served
// the same page, which reads it on the device: the server is never told which day or story.

/** The pages behind the settings. */
const SETTINGS_PAGES = [
  "devices",
  "write-from-anywhere",
  "bring-in-and-take-out",
  "thrown-away",
  "places",
  "passcode",
  "new-passcode",
] as const;
export type SettingsPage = (typeof SETTINGS_PAGES)[number];

export type Place =
  | { view: "write" }
  /** No day: today's. */
  | { view: "paper"; day?: string }
  | { view: "story"; id: string }
  | { view: "papers" }
  | { view: "back"; year?: number }
  | { view: "settings"; page?: SettingsPage };

/** The demo is the same app on an invented year, under an address of its own. */
const DEMO = "/demo";
const base = (): string =>
  location.pathname === DEMO || location.pathname.startsWith(`${DEMO}/`) ? DEMO : "";

export function addressOf(place: Place): string {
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

/** The place an address is of. One that is of nothing is of the blank page. */
export function placeAt(pathname: string): Place {
  const [view, rest] = pathname
    .replace(/^\/demo(?=\/|$)/, "")
    .split("/")
    .slice(1);
  if (view === "paper")
    return /^\d{4}-\d\d-\d\d$/.test(rest ?? "") ? { view, day: rest } : { view };
  if (view === "t" && /^[0-9a-f-]{36}$/.test(rest ?? ""))
    return { view: "story", id: rest as string };
  if (view === "papers") return { view };
  if (view === "back") return /^\d{4}$/.test(rest ?? "") ? { view, year: Number(rest) } : { view };
  if (view === "settings") {
    const page = SETTINGS_PAGES.find((each) => each === rest);
    return page ? { view, page } : { view };
  }
  return { view: "write" };
}

export const samePlace = (a: Place, b: Place): boolean => JSON.stringify(a) === JSON.stringify(b);
