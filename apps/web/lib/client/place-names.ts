// The names of the owner's places, by id (spec 10). A thought's row says
// which place; the name is the place's, so that a rename is on every thought at once.
import { journal } from "./journal";

const names = new Map<string, string>();
let reading: Promise<void> | undefined;
let listening = false;

async function read(): Promise<void> {
  const store = await journal();
  for (const place of await store.places()) names.set(place.id, place.name);
}

/** Reads the names again, now. Resolves with them when they are read. */
function refreshPlaceNames(): Promise<ReadonlyMap<string, string>> {
  reading = read();
  return reading.then(() => names);
}

/** The names as they are on the device. Resolves when they have been read. */
export function placeNames(): Promise<ReadonlyMap<string, string>> {
  if (!listening) {
    listening = true;
    // A place is made with a thought, or pulled with one, or called something else.
    void journal().then((store) => {
      store.onChange(() => void refreshPlaceNames());
      store.onPlaces(() => void refreshPlaceNames());
    });
  }
  return (reading ?? refreshPlaceNames().then(() => undefined)).then(() => names);
}
